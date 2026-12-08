import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import {
  Alert,
  Avatar,
  Badge,
  EmptyState,
  Icon,
  Modal,
  PageHeader,
  ProgressBar,
  Spinner,
  formatDate,
  formatDateTime,
  formatDuration,
  statusTone,
} from './ui.jsx';

const COLUMNS = ['To Do', 'In Progress', 'Code Review', 'Done'];
const TRANSITIONS = {
  'To Do': ['In Progress'],
  'In Progress': ['To Do', 'Code Review'],
  'Code Review': ['In Progress', 'Done'],
  Done: ['In Progress'],
};

function CardDetailModal({ itemId, onClose }) {
  const [item, setItem] = useState(null);
  const [error, setError] = useState('');
  const { notify } = useToast();

  useEffect(() => {
    if (!itemId) return;
    setItem(null);
    setError('');
    api
      .get(`/backlog/${itemId}`)
      .then(setItem)
      .catch((err) => {
        setError(err.message);
        notify(err.message, 'error');
      });
  }, [itemId, notify]);

  return (
    <Modal
      open={Boolean(itemId)}
      title={item?.title || 'Story detail'}
      subtitle={item ? `#${item.id} · ${item.status} · ${item.story_points ?? 0} points` : 'Loading story…'}
      onClose={onClose}
      size="lg"
      footer={
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          Close
        </button>
      }
    >
      {error && <Alert tone="danger" title="Could not load story">{error}</Alert>}
      {!item && !error && <Spinner label="Loading story detail…" />}
      {item && (
        <div className="card-detail">
          <div className="card-detail__badges">
            <Badge tone={statusTone(item.status)} dot>{item.status}</Badge>
            <Badge tone={statusTone(item.priority)}>{item.priority || 'No priority'}</Badge>
            <Badge tone={item.dor_ready ? 'success' : 'danger'}>
              {item.dor_ready ? 'DoR ready' : 'DoR incomplete'}
            </Badge>
            {item.is_blocked && <Badge tone="danger" dot>Blocked</Badge>}
          </div>

          <div className="card-detail__grid">
            <div>
              <h4>Description</h4>
              <p>{item.description || 'No description captured.'}</p>
            </div>
            <div>
              <h4>Acceptance criteria</h4>
              <p>{item.acceptance_criteria || 'No acceptance criteria captured.'}</p>
            </div>
          </div>

          <div className="card-detail__meta">
            <span><strong>Epic</strong>{item.epic_title || '—'}</span>
            <span><strong>Sprint</strong>{item.sprint_name || 'Backlog'}</span>
            <span><strong>Assignee</strong>{item.assignee_name || 'Unassigned'}</span>
            <span><strong>Created</strong>{formatDate(item.created_at)}</span>
          </div>

          {item.subtasks?.length > 0 && (
            <div>
              <h4>Subtasks ({item.subtasks.length})</h4>
              <div className="subtask-list">
                {item.subtasks.map((subtask) => (
                  <div className="subtask-row" key={subtask.id}>
                    <span>#{subtask.id} · {subtask.title}</span>
                    <Badge tone={statusTone(subtask.status)}>{subtask.status}</Badge>
                  </div>
                ))}
              </div>
            </div>
          )}

          {item.impediments?.length > 0 && (
            <div>
              <h4>Impediments</h4>
              <div className="subtask-list">
                {item.impediments.map((impediment) => (
                  <div className="subtask-row" key={impediment.id}>
                    <span>{impediment.description}</span>
                    <Badge tone={impediment.status === 'Open' ? 'danger' : 'success'}>{impediment.status}</Badge>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <h4>Status history</h4>
            <div className="history-list">
              {item.history?.map((event) => (
                <div className="history-row" key={event.id}>
                  <span className="history-row__dot" />
                  <span>
                    {event.from_status ? `${event.from_status} → ` : 'Created as '}
                    <strong>{event.to_status}</strong>
                  </span>
                  <span className="muted-text">
                    {event.changed_by_name || 'System'} · {formatDateTime(event.changed_at)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

function WipOverrideModal({ pending, onClose, onConfirm, saving }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (pending) {
      setReason('');
      setError('');
    }
  }, [pending]);

  if (!pending) return null;
  const { detail } = pending;

  const submit = () => {
    if (!reason.trim()) {
      setError('An audit reason is mandatory for a WIP override.');
      return;
    }
    onConfirm(reason.trim());
  };

  return (
    <Modal
      open
      title="Scrum Master WIP override"
      subtitle={`${detail.column} is at ${detail.current}/${detail.limit}.`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel move
          </button>
          <button type="button" className="btn btn--danger" onClick={submit} disabled={saving}>
            {saving ? 'Overriding…' : 'Override & log'}
          </button>
        </>
      }
    >
      <div className="stack">
        <Alert tone="warning" title="Flow limit reached">
          {detail.message} This override is persisted to <code>wip_overrides</code> with your name and reason.
        </Alert>
        <div className="wip-gauge">
          <div>
            <small>Column</small>
            <strong>{detail.column}</strong>
          </div>
          <div>
            <small>Current cards</small>
            <strong>{detail.current}</strong>
          </div>
          <div>
            <small>WIP limit</small>
            <strong>{detail.limit}</strong>
          </div>
        </div>
        <label className="field">
          <span>Override reason (audited)</span>
          <textarea
            rows={4}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Why is exceeding WIP the least-bad option right now? What will restore flow?"
          />
        </label>
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Modal>
  );
}

export default function ActiveSprintKanban({ onNavigate }) {
  const { user } = useAuth();
  const { notify } = useToast();
  const [sprint, setSprint] = useState(null);
  const [board, setBoard] = useState(null);
  const [impediments, setImpediments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [movingId, setMovingId] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [pendingOverride, setPendingOverride] = useState(null);
  const [overrideSaving, setOverrideSaving] = useState(false);
  const [detailId, setDetailId] = useState(null);
  const [assigneeFilter, setAssigneeFilter] = useState('all');

  const load = useCallback(async () => {
    try {
      const sprintData = await api.get('/sprints');
      const active = sprintData.sprints.find((row) => row.status === 'Active');
      setSprint(active || null);
      if (!active) {
        setBoard(null);
        setImpediments([]);
        return;
      }
      const [boardData, impedimentData] = await Promise.all([
        api.get(`/sprints/${active.id}/board`),
        api.get('/impediments?status=Open'),
      ]);
      setBoard(boardData);
      setImpediments(impedimentData.impediments || []);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const move = useCallback(
    async (item, target, overrideReason) => {
      setMovingId(item.id);
      try {
        const result = await api.post(`/backlog/${item.id}/status`, {
          status: target,
          override_reason: overrideReason || null,
        });
        if (result.wip_override) {
          notify(
            `Moved to ${target}. WIP override #${result.wip_override.override_id} logged for ${result.wip_override.column_name}.`,
            'warning',
          );
        } else {
          notify(result.message, 'success');
        }
        setPendingOverride(null);
        await load();
      } catch (error) {
        if (error.code === 'WIP_LIMIT_EXCEEDED' && error.detail?.can_override) {
          setPendingOverride({ item, target, detail: error.detail });
        } else {
          notify(error.message, 'error');
        }
      } finally {
        setMovingId(null);
        setOverrideSaving(false);
        setDragId(null);
      }
    },
    [load, notify],
  );

  const requestMove = (item, target) => {
    if (!TRANSITIONS[item.status]?.includes(target)) {
      notify(`Invalid transition: ${item.status} → ${target}.`, 'warning');
      return;
    }
    if (board?.readonly) {
      notify('This sprint board is read-only.', 'warning');
      return;
    }
    move(item, target);
  };

  const impedimentsByItem = useMemo(() => {
    const map = {};
    impediments.forEach((impediment) => {
      if (!impediment.item_id) return;
      if (!map[impediment.item_id]) map[impediment.item_id] = [];
      map[impediment.item_id].push(impediment);
    });
    return map;
  }, [impediments]);

  const stories = useMemo(
    () => (board ? COLUMNS.flatMap((column) => board.columns[column] || []) : []),
    [board],
  );

  const assignees = useMemo(() => {
    const map = new Map();
    stories.forEach((story) => {
      if (story.assignee_id) map.set(story.assignee_id, story.assignee_name);
    });
    return [...map.entries()];
  }, [stories]);

  const visibleColumns = useMemo(() => {
    if (!board) return {};
    const result = {};
    COLUMNS.forEach((column) => {
      result[column] = (board.columns[column] || []).filter(
        (story) =>
          assigneeFilter === 'all' || String(story.assignee_id) === String(assigneeFilter),
      );
    });
    return result;
  }, [board, assigneeFilter]);

  const handleDrop = (target) => {
    if (!dragId) return;
    const item = stories.find((story) => story.id === dragId);
    if (item) requestMove(item, target);
    setDragId(null);
  };

  if (loading) {
    return (
      <div className="page">
        <Spinner label="Loading the active sprint board…" />
      </div>
    );
  }

  if (!sprint || !board) {
    return (
      <div className="page">
        <PageHeader
          eyebrow="Delivery execution"
          title="Active sprint board"
          subtitle="The Kanban board activates when a sprint is started."
        />
        <div className="panel">
          <EmptyState
            icon="board"
            title="No active sprint"
            message="Start a planned sprint in Sprint Planning to activate the WIP-limited board."
            action={
              <button type="button" className="btn btn--primary" onClick={() => onNavigate?.('planning')}>
                <Icon name="sprint" size={15} /> Go to Sprint Planning
              </button>
            }
          />
        </div>
      </div>
    );
  }

  const openBlockers = impediments.length;
  const slaBreaches = impediments.filter((impediment) => impediment.sla_breached).length;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Delivery execution"
        title="Active sprint board"
        subtitle={board.sprint.goal || 'No sprint goal recorded.'}
        actions={
          <>
            <button type="button" className="btn btn--ghost" onClick={load}>
              <Icon name="refresh" size={15} /> Refresh
            </button>
            <button type="button" className="btn btn--subtle" onClick={() => onNavigate?.('impediments')}>
              <Icon name="blocker" size={15} /> Blockers ({openBlockers})
            </button>
          </>
        }
      />

      <section className="board-summary">
        <div className="board-summary__main">
          <div className="board-summary__headline">
            <Badge tone={statusTone(board.sprint.status)} dot>{board.sprint.status}</Badge>
            <h2>{board.sprint.name}</h2>
            <span>{formatDate(board.sprint.start_date, 'short')} – {formatDate(board.sprint.end_date, 'short')}</span>
          </div>
          <div className="board-summary__progress">
            <div>
              <small>Points completed</small>
              <strong>{board.sprint.completed_points} / {board.sprint.scope_points}</strong>
            </div>
            <ProgressBar
              value={board.sprint.completed_points}
              max={board.sprint.scope_points || 1}
              tone="success"
            />
            <span className="muted-text">{board.sprint.days_remaining} days remaining</span>
          </div>
        </div>
        <div className="board-summary__stats">
          <div>
            <small>In flight</small>
            <strong>{board.sprint.in_flight}</strong>
          </div>
          <div>
            <small>Overrides</small>
            <strong>{board.overrides.length}</strong>
          </div>
          <div>
            <small>SLA breaches</small>
            <strong className={slaBreaches ? 'text-danger' : ''}>{slaBreaches}</strong>
          </div>
          <div>
            <small>Team filter</small>
            <select value={assigneeFilter} onChange={(event) => setAssigneeFilter(event.target.value)}>
              <option value="all">Everyone</option>
              {assignees.map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {slaBreaches > 0 && (
        <Alert tone="danger" title={`${slaBreaches} impediment${slaBreaches > 1 ? 's' : ''} beyond the 24h SLA`}>
          Open blockers are visibly marked on their cards. Resolve or escalate them in the impediment tracker.
        </Alert>
      )}

      <div className="kanban">
        {COLUMNS.map((column) => {
          const columnStories = visibleColumns[column] || [];
          const wip = board.wip[column];
          const atLimit = wip.limit !== null && wip.used >= wip.limit;
          return (
            <section
              key={column}
              className={`kanban-column kanban-column--${column.replaceAll(' ', '-').toLowerCase()} ${atLimit ? 'is-at-limit' : ''}`}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => handleDrop(column)}
            >
              <header className="kanban-column__head">
                <div>
                  <span className="kanban-column__dot" />
                  <h3>{column}</h3>
                  <span className="kanban-column__count">
                    {wip.limit !== null ? `${wip.used} / ${wip.limit}` : columnStories.length}
                  </span>
                </div>
                {wip.limit !== null && (
                  <span className={`wip-pill ${atLimit ? 'wip-pill--limit' : ''}`}>
                    WIP {atLimit ? 'limit' : 'open'}
                  </span>
                )}
              </header>

              <div className="kanban-column__body">
                {columnStories.map((story) => {
                  const blockers = impedimentsByItem[story.id] || [];
                  const doneSubtasks = (story.subtasks || []).filter(
                    (subtask) => subtask.status === 'Done',
                  ).length;
                  const allowed = TRANSITIONS[story.status] || [];
                  return (
                    <article
                      key={story.id}
                      className={`kanban-card ${story.is_blocked ? 'kanban-card--blocked' : ''} ${movingId === story.id ? 'is-moving' : ''}`}
                      draggable={!board.readonly}
                      onDragStart={() => setDragId(story.id)}
                      onDragEnd={() => setDragId(null)}
                    >
                      <div className="kanban-card__top">
                        <span className="kanban-card__epic">{story.epic_title || 'No epic'}</span>
                        <span className="points-pill">{story.story_points ?? 0}</span>
                      </div>
                      <button type="button" className="kanban-card__title" onClick={() => setDetailId(story.id)}>
                        {story.title}
                      </button>

                      <div className="kanban-card__tags">
                        {story.is_blocked && (
                          <Badge tone="danger" className="mini-badge">
                            <Icon name="blocker" size={11} /> {story.open_impediments} blocker{story.open_impediments > 1 ? 's' : ''}
                          </Badge>
                        )}
                        {story.carryover_reason && (
                          <Badge tone="warning" className="mini-badge">{story.carryover_reason}</Badge>
                        )}
                        {story.subtask_count > 0 && (
                          <span className="kanban-card__subtasks">{doneSubtasks}/{story.subtask_count} subtasks</span>
                        )}
                      </div>

                      {blockers.length > 0 && (
                        <div className="kanban-card__blocker">
                          <Icon name="alert" size={13} />
                          <span>{blockers[0].description}</span>
                        </div>
                      )}

                      <footer className="kanban-card__footer">
                        <span className="assignee-cell">
                          {story.assignee_name ? (
                            <>
                              <Avatar initials={story.assignee_initials} name={story.assignee_name} size="xs" />
                              <span>{story.assignee_name.split(' ')[0]}</span>
                            </>
                          ) : (
                            <span className="muted-text">Unassigned</span>
                          )}
                        </span>
                        <span className="move-controls">
                          {allowed.map((target) => (
                            <button
                              type="button"
                              key={target}
                              className="move-btn"
                              onClick={() => requestMove(story, target)}
                              disabled={movingId === story.id || board.readonly}
                              title={`Move to ${target}`}
                            >
                              {COLUMNS.indexOf(target) < COLUMNS.indexOf(story.status) ? (
                                <Icon name="arrowLeft" size={13} />
                              ) : (
                                <Icon name="arrowRight" size={13} />
                              )}
                              <span>{target}</span>
                            </button>
                          ))}
                        </span>
                      </footer>
                    </article>
                  );
                })}

                {columnStories.length === 0 && (
                  <div className="kanban-empty">
                    <Icon name="board" size={18} />
                    <span>Drop cards here</span>
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <div className="board-lower">
        <section className="panel override-audit">
          <div className="panel__head">
            <div>
              <h2>WIP override audit trail</h2>
              <p>Every forced move is attributable, reasoned and reviewable.</p>
            </div>
            <Badge tone="violet">{board.overrides.length} this sprint</Badge>
          </div>
          {board.overrides.length === 0 ? (
            <p className="muted-text">No WIP overrides have been used in this sprint.</p>
          ) : (
            <div className="audit-list">
              {board.overrides.map((override) => (
                <div className="audit-row" key={override.id}>
                  <span className="audit-row__icon"><Icon name="shield" size={14} /></span>
                  <div>
                    <strong>{override.column_name}</strong>
                    <p>{override.reason}</p>
                    <small>{override.overridden_by_name} · {formatDateTime(override.created_at)}</small>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel wip-policy">
          <h3>Flow policy</h3>
          <p>Cards may only move along legal transitions. WIP limits count active sprint stories.</p>
          <div className="wip-policy__rows">
            {['In Progress', 'Code Review'].map((column) => (
              <div key={column}>
                <span>{column}</span>
                <strong>{board.wip[column].used} / {board.wip[column].limit}</strong>
              </div>
            ))}
          </div>
          <ul className="check-list">
            <li><Icon name="check" size={14} /> Non-SM overrides return HTTP 409</li>
            <li><Icon name="check" size={14} /> SM override requires a reason</li>
            <li><Icon name="check" size={14} /> Every move writes status_history</li>
          </ul>
          <div className="guide-panel__note">
            <Icon name="clock" size={15} />
            <span>Impediment age is calculated live; &gt; 24h means SLA breached.</span>
          </div>
        </section>
      </div>

      <WipOverrideModal
        pending={pendingOverride}
        saving={overrideSaving}
        onClose={() => setPendingOverride(null)}
        onConfirm={async (reason) => {
          if (!pendingOverride) return;
          setOverrideSaving(true);
          await move(pendingOverride.item, pendingOverride.target, reason);
        }}
      />
      <CardDetailModal itemId={detailId} onClose={() => setDetailId(null)} />
    </div>
  );
}
