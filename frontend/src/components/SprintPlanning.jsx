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
  statusTone,
} from './ui.jsx';

const CARRYOVER_REASONS = ['Scope Creep', 'Underestimated', 'External Dependency', 'Technical Blocker'];

function toInputDate(date) {
  const d = new Date(date);
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60000).toISOString().slice(0, 10);
}

function addDays(value, days) {
  const date = new Date(value);
  date.setDate(date.getDate() + days);
  return date;
}

function CreateSprintModal({ open, onClose, recommendation, sprints, onSaved }) {
  const { notify } = useToast();
  const [form, setForm] = useState({ name: '', goal: '', start_date: '', end_date: '', capacity_points: 29 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const active = sprints.find((sprint) => sprint.status === 'Active');
    const planned = sprints.find((sprint) => sprint.status === 'Planned');
    const anchor = planned?.end_date || active?.end_date || new Date();
    const start = addDays(anchor, 3);
    setForm({
      name: `Sprint ${sprints.length + 18} - ${new Date().getFullYear()}`,
      goal: '',
      start_date: toInputDate(start),
      end_date: toInputDate(addDays(start, 13)),
      capacity_points: recommendation?.recommended_capacity || 29,
    });
    setError('');
  }, [open, recommendation, sprints]);

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/sprints', {
        ...form,
        capacity_points: Number(form.capacity_points),
      });
      notify('Sprint created as Planned.', 'success');
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Create sprint"
      subtitle="Capacity is a commitment guardrail, not a target to fill."
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="sprint-form" className="btn btn--primary" disabled={saving}>
            {saving ? 'Creating…' : 'Create sprint'}
          </button>
        </>
      }
    >
      <form id="sprint-form" className="form-grid" onSubmit={submit}>
        {error && (
          <div className="span-2">
            <Alert tone="danger" title="Could not create sprint">
              {error}
            </Alert>
          </div>
        )}
        <label className="field span-2">
          <span>Sprint name</span>
          <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        </label>
        <label className="field span-2">
          <span>Sprint goal</span>
          <textarea
            rows={2}
            value={form.goal}
            onChange={(event) => setForm({ ...form, goal: event.target.value })}
            placeholder="A single outcome the team can commit to."
          />
        </label>
        <label className="field">
          <span>Start date</span>
          <input
            type="date"
            value={form.start_date}
            onChange={(event) => setForm({ ...form, start_date: event.target.value })}
            required
          />
        </label>
        <label className="field">
          <span>End date</span>
          <input
            type="date"
            value={form.end_date}
            onChange={(event) => setForm({ ...form, end_date: event.target.value })}
            required
          />
        </label>
        <label className="field">
          <span>Capacity (points)</span>
          <input
            type="number"
            min="0"
            value={form.capacity_points}
            onChange={(event) => setForm({ ...form, capacity_points: event.target.value })}
            required
          />
        </label>
        <div className="field">
          <span>Velocity signal</span>
          <div className="inline-hint">
            <Icon name="analytics" size={15} />
            Use the 3-sprint average of {recommendation?.average_velocity ?? 0} pts
          </div>
        </div>
        <div className="span-2">
          <Alert tone="info">
            The rolling average recommendation is {recommendation?.recommended_capacity ?? 0} points. Only a
            Scrum Master can deliberately commit above capacity.
          </Alert>
        </div>
      </form>
    </Modal>
  );
}

function StartSprintModal({ sprint, open, onClose, onStarted }) {
  const { notify } = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) setError('');
  }, [open]);

  const start = async () => {
    setSaving(true);
    setError('');
    try {
      const result = await api.post(`/sprints/${sprint.id}/start`);
      notify(result.message, 'success');
      onStarted();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!sprint) return null;
  return (
    <Modal
      open={open}
      title="Start sprint"
      subtitle="Once active, committed points are snapshotted for velocity and burndown."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary" onClick={start} disabled={saving}>
            <Icon name="play" size={15} /> {saving ? 'Starting…' : 'Start sprint'}
          </button>
        </>
      }
    >
      <div className="stack">
        {error && <Alert tone="danger" title="Sprint could not start">{error}</Alert>}
        <div className="confirm-summary">
          <div>
            <small>Sprint</small>
            <strong>{sprint.name}</strong>
          </div>
          <div>
            <small>Scope</small>
            <strong>{sprint.scope_points} points</strong>
          </div>
          <div>
            <small>Capacity</small>
            <strong>{sprint.capacity_points} points</strong>
          </div>
          <div>
            <small>Dates</small>
            <strong>{formatDate(sprint.start_date, 'short')} – {formatDate(sprint.end_date, 'short')}</strong>
          </div>
        </div>
        {sprint.scope_points > sprint.capacity_points && (
          <Alert tone="warning" title="Over capacity">
            This sprint is already over capacity. Starting it snapshots an over-commitment.
          </Alert>
        )}
        {sprint.scope_points === 0 && (
          <Alert tone="warning" title="Empty sprint">
            No stories are planned yet. You can still start, but there is nothing to deliver.
          </Alert>
        )}
        <p className="muted-text">
          Starting moves all Backlog-scoped items to To Do, logs the transition for every card and locks in
          the committed point baseline.
        </p>
      </div>
    </Modal>
  );
}

function CloseSprintModal({ sprint, detail, open, onClose, onClosed }) {
  const { notify } = useToast();
  const [reasons, setReasons] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const incomplete = detail?.incomplete_stories || [];

  useEffect(() => {
    if (!open) return;
    setError('');
    setReasons(
      Object.fromEntries((detail?.incomplete_stories || []).map((story) => [story.id, 'Scope Creep'])),
    );
  }, [open, detail]);

  if (!sprint) return null;

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const result = await api.post(`/sprints/${sprint.id}/close`, {
        carryovers: incomplete.map((story) => ({
          item_id: story.id,
          reason: reasons[story.id] || 'Scope Creep',
        })),
      });
      notify(result.message, 'success');
      onClosed();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const carriedPoints = incomplete.reduce((sum, story) => sum + Number(story.story_points || 0), 0);

  return (
    <Modal
      open={open}
      title="Close sprint & record carryover"
      subtitle="Incomplete stories cannot silently roll forward."
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--danger" onClick={submit} disabled={saving}>
            {saving ? 'Closing…' : 'Close sprint'}
          </button>
        </>
      }
    >
      <div className="stack">
        {error && <Alert tone="danger" title="Sprint could not close">{error}</Alert>}
        <div className="confirm-summary">
          <div>
            <small>Completed</small>
            <strong>{detail?.sprint?.completed_points ?? 0} pts</strong>
          </div>
          <div>
            <small>Committed</small>
            <strong>{detail?.sprint?.committed ?? sprint.committed} pts</strong>
          </div>
          <div>
            <small>Carrying back</small>
            <strong>{incomplete.length} stories · {carriedPoints} pts</strong>
          </div>
        </div>

        {incomplete.length === 0 ? (
          <Alert tone="success" title="Everything is done">
            No carryover reasons are required. Closing marks the sprint Completed and preserves delivery history.
          </Alert>
        ) : (
          <>
            <Alert tone="warning" title="Carryover reason required">
              Each incomplete story is returned to the product backlog (sprint_id = NULL) with a reason tag.
            </Alert>
            <div className="carryover-list">
              {incomplete.map((story) => (
                <div className="carryover-row" key={story.id}>
                  <div className="carryover-row__main">
                    <strong>{story.title}</strong>
                    <span className="muted-text">
                      #{story.id} · {story.status} · {story.story_points} pts · {story.assignee_name || 'Unassigned'}
                    </span>
                  </div>
                  <select
                    value={reasons[story.id] || 'Scope Creep'}
                    onChange={(event) =>
                      setReasons((current) => ({ ...current, [story.id]: event.target.value }))
                    }
                    aria-label={`Carryover reason for ${story.title}`}
                  >
                    {CARRYOVER_REASONS.map((reason) => (
                      <option key={reason}>{reason}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </>
        )}

        <p className="muted-text">
          Completed items keep their sprint reference for velocity, cycle-time and commitment-reliability
          analytics. Only unfinished work leaves the sprint.
        </p>
      </div>
    </Modal>
  );
}

function AddStoriesModal({ open, sprint, stories, onClose, onAdded }) {
  const { user } = useAuth();
  const { notify } = useToast();
  const [selected, setSelected] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setSelected([]);
      setError('');
    }
  }, [open]);

  if (!sprint) return null;

  const selectedPoints = stories
    .filter((story) => selected.includes(story.id))
    .reduce((sum, story) => sum + Number(story.story_points || 0), 0);
  const projected = sprint.scope_points + selectedPoints;
  const over = projected > sprint.capacity_points;

  const submit = async () => {
    if (selected.length === 0) {
      setError('Select at least one story.');
      return;
    }
    setSaving(true);
    setError('');
    let added = 0;
    try {
      for (const id of selected) {
        await api.post(`/backlog/${id}/assign`, { sprint_id: sprint.id });
        added += 1;
      }
      notify(`${added} stor${added === 1 ? 'y' : 'ies'} added to ${sprint.name}.`, 'success');
      onAdded();
      onClose();
    } catch (err) {
      if (added > 0) {
        notify(`${added} stor${added === 1 ? 'y was' : 'ies were'} added before the guardrail stopped the rest.`, 'warning');
        onAdded();
      }
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Add ready stories"
      subtitle={`Only DoR-ready, unplanned stories are shown for ${sprint.name}.`}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={submit}
            disabled={saving || (over && user.role !== 'Scrum Master')}
          >
            {saving ? 'Adding…' : `Add ${selected.length || ''} stor${selected.length === 1 ? 'y' : 'ies'}`}
          </button>
        </>
      }
    >
      <div className="stack">
        {error && <Alert tone="danger" title="Capacity guardrail">{error}</Alert>}
        <div className="scope-preview">
          <div>
            <small>Current scope</small>
            <strong>{sprint.scope_points} pts</strong>
          </div>
          <div>
            <small>Selected</small>
            <strong>+{selectedPoints} pts</strong>
          </div>
          <div>
            <small>Projected / capacity</small>
            <strong className={over ? 'text-danger' : ''}>{projected} / {sprint.capacity_points}</strong>
          </div>
        </div>
        {over && (
          <Alert tone={user.role === 'Scrum Master' ? 'warning' : 'danger'} title="Over capacity">
            {user.role === 'Scrum Master'
              ? 'As Scrum Master you may over-commit, but this will be flagged.'
              : 'Reduce the selection. Only a Scrum Master can exceed capacity.'}
          </Alert>
        )}
        <div className="story-pick-list">
          {stories.length === 0 && (
            <EmptyState
              icon="backlog"
              title="No ready stories available"
              message="Refine stories in the backlog until they pass the DoR gate."
            />
          )}
          {stories.map((story) => (
            <label className={`story-pick ${selected.includes(story.id) ? 'is-selected' : ''}`} key={story.id}>
              <input
                type="checkbox"
                checked={selected.includes(story.id)}
                onChange={(event) =>
                  setSelected((current) =>
                    event.target.checked
                      ? [...current, story.id]
                      : current.filter((id) => id !== story.id),
                  )
                }
              />
              <span className="story-pick__main">
                <strong>{story.title}</strong>
                <span>
                  {story.epic_title || 'No epic'} · {story.priority} priority
                </span>
              </span>
              <span className="points-pill">{story.story_points}</span>
            </label>
          ))}
        </div>
      </div>
    </Modal>
  );
}

export default function SprintPlanning() {
  const { user } = useAuth();
  const { notify } = useToast();
  const [sprints, setSprints] = useState([]);
  const [recommendation, setRecommendation] = useState(null);
  const [readyStories, setReadyStories] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');

  const canManage = ['Product Owner', 'Scrum Master'].includes(user?.role);

  const load = useCallback(async () => {
    try {
      const [sprintData, recData, backlogData] = await Promise.all([
        api.get('/sprints'),
        api.get('/sprints/recommendation'),
        api.get('/backlog?item_type=Story&unassigned=true'),
      ]);
      setSprints(sprintData.sprints);
      setRecommendation(recData);
      setReadyStories(backlogData.items.filter((story) => story.dor_ready));
      setSelectedId((current) => {
        if (current && sprintData.sprints.some((sprint) => sprint.id === current)) return current;
        return (
          sprintData.sprints.find((sprint) => sprint.status === 'Active')?.id ||
          sprintData.sprints.find((sprint) => sprint.status === 'Planned')?.id ||
          sprintData.sprints[0]?.id ||
          null
        );
      });
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const loadDetail = useCallback(async (id) => {
    if (!id) {
      setDetail(null);
      return;
    }
    setDetailLoading(true);
    try {
      const data = await api.get(`/sprints/${id}`);
      setDetail(data);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setDetailLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const selected = sprints.find((sprint) => sprint.id === selectedId) || detail?.sprint;
  const filteredSprints = useMemo(
    () => (statusFilter === 'all' ? sprints : sprints.filter((sprint) => sprint.status === statusFilter)),
    [sprints, statusFilter],
  );

  const refresh = async () => {
    await load();
    if (selectedId) await loadDetail(selectedId);
  };

  const removeItem = async (item) => {
    try {
      await api.post(`/backlog/${item.id}/unassign`);
      notify(`"${item.title}" removed from the sprint.`, 'success');
      refresh();
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  if (loading && sprints.length === 0) {
    return (
      <div className="page">
        <Spinner label="Loading sprint calendar and capacity signals…" />
      </div>
    );
  }

  const sprintStories = (detail?.items || []).filter((item) => item.item_type === 'Story');
  const activeCount = sprints.filter((sprint) => sprint.status === 'Active').length;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Sprint planning"
        title="Plan with evidence, not optimism"
        subtitle="Balance scope against 3-sprint rolling velocity and let the capacity guardrail protect the team."
        actions={
          canManage ? (
            <button type="button" className="btn btn--primary" onClick={() => setCreateOpen(true)}>
              <Icon name="plus" size={16} /> New sprint
            </button>
          ) : (
            <Badge tone="info">Developer view · planning is read-only</Badge>
          )
        }
      />

      <section className="velocity-banner">
        <div className="velocity-banner__main">
          <span className="eyebrow">Planning signal</span>
          <div className="velocity-banner__number">
            {recommendation?.average_velocity ?? 0}
            <small>pts avg</small>
          </div>
          <p>
            Three-sprint rolling velocity. Recommended capacity:{' '}
            <strong>{recommendation?.recommended_capacity ?? 0} points</strong>
          </p>
          <div className="velocity-bars">
            {(recommendation?.sprints_considered || [])
              .slice()
              .reverse()
              .map((sprint) => {
                const max = Math.max(...(recommendation?.sprints_considered || []).map((row) => row.capacity || 1), 1);
                return (
                  <div className="velocity-bar" key={sprint.id}>
                    <span className="velocity-bar__label">{sprint.name.split(' - ')[0]}</span>
                    <div className="velocity-bar__track">
                      <span style={{ width: `${(sprint.completed / max) * 100}%` }} />
                    </div>
                    <strong>{sprint.completed}</strong>
                  </div>
                );
              })}
            {(!recommendation?.sprints_considered || recommendation.sprints_considered.length === 0) && (
              <span className="muted-text">Complete a sprint to build a velocity baseline.</span>
            )}
          </div>
        </div>
        <div className="velocity-banner__side">
          <div className="velocity-signal">
            <Icon name="shield" size={18} />
            <div>
              <strong>Capacity guardrail armed</strong>
              <span>PO/Dev over-commitment is blocked. SM overrides are explicit.</span>
            </div>
          </div>
          <div className="velocity-signal">
            <Icon name="sprint" size={18} />
            <div>
              <strong>{activeCount} active sprint</strong>
              <span>Only one may be active at a time.</span>
            </div>
          </div>
          <div className="velocity-signal">
            <Icon name="backlog" size={18} />
            <div>
              <strong>{readyStories.length} ready stories</strong>
              <span>Passed the server DoR gate and available to plan.</span>
            </div>
          </div>
        </div>
      </section>

      <div className="planning-layout">
        <aside className="panel sprint-list-panel">
          <div className="panel__head">
            <div>
              <h2>Sprint calendar</h2>
              <p>Completed sprints remain available for review.</p>
            </div>
          </div>
          <div className="filter-row filter-row--tight">
            {['all', 'Planned', 'Active', 'Completed'].map((value) => (
              <button
                type="button"
                key={value}
                className={`chip chip--small ${statusFilter === value ? 'chip--active' : ''}`}
                onClick={() => setStatusFilter(value)}
              >
                {value === 'all' ? 'All' : value}
              </button>
            ))}
          </div>
          <div className="sprint-list">
            {filteredSprints.map((sprint) => (
              <button
                type="button"
                key={sprint.id}
                className={`sprint-list-item ${sprint.id === selectedId ? 'is-selected' : ''}`}
                onClick={() => setSelectedId(sprint.id)}
              >
                <div className="sprint-list-item__top">
                  <strong>{sprint.name}</strong>
                  <Badge tone={statusTone(sprint.status)} dot>{sprint.status}</Badge>
                </div>
                <span className="sprint-list-item__dates">
                  {formatDate(sprint.start_date, 'short')} – {formatDate(sprint.end_date, 'short')}
                </span>
                <ProgressBar
                  value={sprint.scope_points}
                  max={sprint.capacity_points || 1}
                  tone={sprint.scope_points > sprint.capacity_points ? 'danger' : 'primary'}
                />
                <div className="sprint-list-item__meta">
                  <span>{sprint.scope_points} / {sprint.capacity_points} pts</span>
                  <span>{sprint.completed_points} done</span>
                </div>
              </button>
            ))}
            {filteredSprints.length === 0 && (
              <EmptyState icon="sprint" title="No sprints in this view" message="Change the status filter." />
            )}
          </div>
        </aside>

        <section className="panel sprint-workspace">
          {detailLoading && !detail && <Spinner label="Loading sprint detail…" />}
          {!detailLoading && !selected && (
            <EmptyState
              icon="sprint"
              title="Select a sprint"
              message="Choose a sprint from the calendar to inspect its scope."
            />
          )}
          {selected && (
            <>
              <div className="workspace-head">
                <div>
                  <div className="workspace-head__meta">
                    <Badge tone={statusTone(selected.status)} dot>{selected.status}</Badge>
                    <span>{formatDate(selected.start_date)} – {formatDate(selected.end_date)}</span>
                    <span>{selected.days_remaining} days remaining</span>
                  </div>
                  <h2>{selected.name}</h2>
                  <p className="workspace-goal">{selected.goal || 'No sprint goal recorded.'}</p>
                </div>
                <div className="workspace-actions">
                  {canManage && selected.status === 'Planned' && (
                    <button type="button" className="btn btn--primary" onClick={() => setStartOpen(true)}>
                      <Icon name="play" size={15} /> Start sprint
                    </button>
                  )}
                  {canManage && selected.status === 'Active' && (
                    <button type="button" className="btn btn--danger" onClick={() => setCloseOpen(true)}>
                      <Icon name="flag" size={15} /> Close sprint
                    </button>
                  )}
                  {canManage && selected.status !== 'Completed' && (
                    <button type="button" className="btn btn--subtle" onClick={() => setAddOpen(true)}>
                      <Icon name="plus" size={15} /> Add ready stories
                    </button>
                  )}
                </div>
              </div>

              <div className="workspace-metrics">
                <div className="workspace-metric">
                  <small>Scope / capacity</small>
                  <strong className={selected.scope_points > selected.capacity_points ? 'text-danger' : ''}>
                    {selected.scope_points} / {selected.capacity_points}
                  </strong>
                  <ProgressBar
                    value={selected.scope_points}
                    max={selected.capacity_points || 1}
                    tone={selected.scope_points > selected.capacity_points ? 'danger' : 'primary'}
                  />
                </div>
                <div className="workspace-metric">
                  <small>Committed at start</small>
                  <strong>{selected.committed || 'Not started'}</strong>
                  <span className="muted-text">
                    {selected.status === 'Planned' ? 'Snapshotted on start' : 'Velocity baseline'}
                  </span>
                </div>
                <div className="workspace-metric">
                  <small>Completed</small>
                  <strong>{selected.completed_points} pts</strong>
                  <span className="muted-text">
                    {selected.total_items} stories · {selected.done_items} done
                  </span>
                </div>
                <div className="workspace-metric">
                  <small>Flow state</small>
                  <strong>{selected.in_flight} in flight</strong>
                  <span className="muted-text">
                    {detail?.wip?.['In Progress']?.used ?? 0} / {detail?.wip?.['In Progress']?.limit ?? 3} in progress
                  </span>
                </div>
              </div>

              <div className="scope-head">
                <div>
                  <h3>Sprint scope</h3>
                  <p>{sprintStories.length} stories currently reference this sprint.</p>
                </div>
                <span className="muted-text">Progress {selected.progress}%</span>
              </div>

              <div className="scope-list">
                {sprintStories.map((story) => (
                  <div className="scope-row" key={story.id}>
                    <div className="scope-row__main">
                      <div className="scope-row__title">
                        <Badge tone={statusTone(story.status)}>{story.status}</Badge>
                        <strong>{story.title}</strong>
                        {story.is_blocked && (
                          <Badge tone="danger" className="mini-badge">
                            <Icon name="blocker" size={11} /> Blocked
                          </Badge>
                        )}
                        {story.carryover_reason && (
                          <Badge tone="warning" className="mini-badge">{story.carryover_reason}</Badge>
                        )}
                      </div>
                      <div className="scope-row__meta">
                        <span>#{story.id}</span>
                        <span>{story.epic_title || 'No epic'}</span>
                        <span>{story.subtask_count} subtasks</span>
                        {story.assignee_name && (
                          <span className="assignee-cell">
                            <Avatar initials={story.assignee_initials} name={story.assignee_name} size="xs" />
                            {story.assignee_name}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="points-pill">{story.story_points ?? 0}</span>
                    {canManage && selected.status !== 'Completed' && story.status !== 'Done' && (
                      <button
                        type="button"
                        className="icon-btn icon-btn--soft"
                        title="Remove from sprint"
                        onClick={() => removeItem(story)}
                      >
                        <Icon name="close" size={15} />
                      </button>
                    )}
                  </div>
                ))}
                {sprintStories.length === 0 && (
                  <EmptyState
                    icon="backlog"
                    title="No stories planned"
                    message={selected.status === 'Completed' ? 'This sprint had no recorded scope.' : 'Add ready stories to shape the sprint goal.'}
                    action={
                      canManage && selected.status !== 'Completed' ? (
                        <button type="button" className="btn btn--primary btn--sm" onClick={() => setAddOpen(true)}>
                          <Icon name="plus" size={14} /> Add ready stories
                        </button>
                      ) : null
                    }
                  />
                )}
              </div>

              {selected.status === 'Completed' && (
                <div className="sprint-closed-note">
                  <Icon name="check" size={16} />
                  <span>
                    Sprint closed · {selected.completed_points} of {selected.committed} committed points delivered
                    {selected.committed ? ` (${Math.round((selected.completed_points / selected.committed) * 100)}% reliability)` : ''}.
                  </span>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <CreateSprintModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        recommendation={recommendation}
        sprints={sprints}
        onSaved={load}
      />
      <StartSprintModal
        sprint={selected}
        open={startOpen}
        onClose={() => setStartOpen(false)}
        onStarted={refresh}
      />
      <CloseSprintModal
        sprint={selected}
        detail={detail}
        open={closeOpen}
        onClose={() => setCloseOpen(false)}
        onClosed={refresh}
      />
      <AddStoriesModal
        open={addOpen}
        sprint={selected}
        stories={readyStories}
        onClose={() => setAddOpen(false)}
        onAdded={refresh}
      />
    </div>
  );
}
