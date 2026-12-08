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

const POINTS = [1, 2, 3, 5, 8, 13];
const PRIORITIES = ['High', 'Medium', 'Low'];

function DorChecks({ dor, compact = false }) {
  if (!dor?.applicable) {
    return <span className="muted-text">Not applicable to subtasks</span>;
  }
  return (
    <div className={`dor-checks ${compact ? 'dor-checks--compact' : ''}`}>
      {(dor.checks || []).map((check) => (
        <div key={check.criterion} className={`dor-check ${check.passed ? 'is-pass' : 'is-fail'}`}>
          <span className="dor-check__icon">
            <Icon name={check.passed ? 'check' : 'close'} size={13} />
          </span>
          <span>{check.criterion}</span>
        </div>
      ))}
      {!compact && dor.missing?.length > 0 && (
        <Alert tone="danger" title="Definition of Ready is not met">
          <ul className="tight-list">
            {dor.missing.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Alert>
      )}
    </div>
  );
}

function ItemFormModal({ open, onClose, item, epics, stories, users, onSaved }) {
  const { notify } = useToast();
  const editing = Boolean(item);
  const [form, setForm] = useState({
    item_type: 'Story',
    title: '',
    description: '',
    acceptance_criteria: '',
    story_points: '',
    priority: '',
    epic_id: '',
    parent_story_id: '',
    assignee_id: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setForm(
      item
        ? {
            item_type: item.item_type,
            title: item.title || '',
            description: item.description || '',
            acceptance_criteria: item.acceptance_criteria || '',
            story_points: item.story_points ?? '',
            priority: item.priority || '',
            epic_id: item.epic_id ?? '',
            parent_story_id: item.parent_story_id ?? '',
            assignee_id: item.assignee_id ?? '',
          }
        : {
            item_type: 'Story',
            title: '',
            description: '',
            acceptance_criteria: '',
            story_points: '',
            priority: '',
            epic_id: epics[0]?.id ?? '',
            parent_story_id: '',
            assignee_id: '',
          },
    );
  }, [open, item, epics]);

  const isStory = form.item_type === 'Story';
  const acOk = form.acceptance_criteria.trim().length > 0;
  const pointsOk = POINTS.includes(Number(form.story_points));
  const priorityOk = Boolean(form.priority);
  const ready = isStory && acOk && pointsOk && priorityOk;

  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    if (!form.title.trim()) {
      setError('Title is required.');
      return;
    }
    if (!isStory && !form.parent_story_id) {
      setError('Choose a parent story for the subtask.');
      return;
    }
    setSaving(true);
    setError('');
    const payload = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      acceptance_criteria: form.acceptance_criteria.trim() || null,
      story_points: form.story_points === '' ? null : Number(form.story_points),
      priority: form.priority || null,
      epic_id: form.epic_id ? Number(form.epic_id) : null,
      assignee_id: form.assignee_id ? Number(form.assignee_id) : null,
    };
    try {
      if (editing) {
        await api.patch(`/backlog/${item.id}`, payload);
        notify('Backlog item updated.', 'success');
      } else {
        await api.post('/backlog', {
          ...payload,
          item_type: form.item_type,
          parent_story_id: !isStory && form.parent_story_id ? Number(form.parent_story_id) : null,
        });
        notify(isStory ? 'Story created in the product backlog.' : 'Subtask created.', 'success');
      }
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
      title={editing ? 'Refine backlog item' : 'Create backlog item'}
      subtitle="DoR fields are validated again by the server when the story enters a sprint."
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="item-form" className="btn btn--primary" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Create item'}
          </button>
        </>
      }
    >
      <form id="item-form" className="form-grid" onSubmit={submit}>
        {error && (
          <div className="span-2">
            <Alert tone="danger" title="Could not save">
              {error}
            </Alert>
          </div>
        )}

        {!editing && (
          <div className="field span-2">
            <span>Item type</span>
            <div className="segmented">
              <button
                type="button"
                className={form.item_type === 'Story' ? 'is-active' : ''}
                onClick={() => setForm((current) => ({ ...current, item_type: 'Story' }))}
              >
                Story
              </button>
              <button
                type="button"
                className={form.item_type === 'Subtask' ? 'is-active' : ''}
                onClick={() => setForm((current) => ({ ...current, item_type: 'Subtask' }))}
              >
                Subtask
              </button>
            </div>
          </div>
        )}

        <label className="field span-2">
          <span>Title</span>
          <input value={form.title} onChange={update('title')} placeholder="e.g. Save payment methods for repeat shoppers" />
        </label>

        <label className="field span-2">
          <span>Description</span>
          <textarea
            rows={3}
            value={form.description}
            onChange={update('description')}
            placeholder="Implementation context, constraints and open questions."
          />
        </label>

        <label className="field span-2">
          <span>Acceptance criteria</span>
          <textarea
            rows={3}
            value={form.acceptance_criteria}
            onChange={update('acceptance_criteria')}
            placeholder="Given / when / then. Required for Definition of Ready."
          />
        </label>

        <label className="field">
          <span>Story points</span>
          <select value={form.story_points} onChange={update('story_points')}>
            <option value="">Not estimated</option>
            {POINTS.map((point) => (
              <option key={point} value={point}>
                {point}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Priority</span>
          <select value={form.priority} onChange={update('priority')}>
            <option value="">Not set</option>
            {PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {priority}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Epic</span>
          <select value={form.epic_id} onChange={update('epic_id')}>
            <option value="">No epic</option>
            {epics.map((epic) => (
              <option key={epic.id} value={epic.id}>
                {epic.title}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Assignee</span>
          <select value={form.assignee_id} onChange={update('assignee_id')}>
            <option value="">Unassigned</option>
            {users.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name} · {member.role}
              </option>
            ))}
          </select>
        </label>

        {!isStory && (
          <label className="field span-2">
            <span>Parent story</span>
            <select value={form.parent_story_id} onChange={update('parent_story_id')}>
              <option value="">Select a parent story</option>
              {stories
                .filter((story) => story.id !== item?.id)
                .map((story) => (
                  <option key={story.id} value={story.id}>
                    #{story.id} · {story.title}
                  </option>
                ))}
            </select>
          </label>
        )}

        <div className="span-2 dor-preview">
          <div className="dor-preview__head">
            <span>Live Definition of Ready</span>
            {isStory ? (
              <Badge tone={ready ? 'success' : 'danger'} dot>
                {ready ? 'Ready for sprint' : 'Not ready'}
              </Badge>
            ) : (
              <Badge tone="neutral">DoR not applicable</Badge>
            )}
          </div>
          {isStory && (
            <div className="dor-preview__checks">
              <span className={acOk ? 'is-pass' : 'is-fail'}>
                <Icon name={acOk ? 'check' : 'close'} size={13} /> Acceptance criteria
              </span>
              <span className={pointsOk ? 'is-pass' : 'is-fail'}>
                <Icon name={pointsOk ? 'check' : 'close'} size={13} /> Fibonacci points
              </span>
              <span className={priorityOk ? 'is-pass' : 'is-fail'}>
                <Icon name={priorityOk ? 'check' : 'close'} size={13} /> Priority set
              </span>
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}

function EpicModal({ open, onClose, onSaved }) {
  const { notify } = useToast();
  const [form, setForm] = useState({ title: '', description: '', status: 'Open' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setForm({ title: '', description: '', status: 'Open' });
      setError('');
    }
  }, [open]);

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/epics', form);
      notify('Epic created.', 'success');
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
      title="Create epic"
      subtitle="Group outcome-oriented work under a durable product theme."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="epic-form" className="btn btn--primary" disabled={saving}>
            {saving ? 'Creating…' : 'Create epic'}
          </button>
        </>
      }
    >
      <form id="epic-form" className="form-grid" onSubmit={submit}>
        {error && (
          <div className="span-2">
            <Alert tone="danger" title="Could not create epic">
              {error}
            </Alert>
          </div>
        )}
        <label className="field span-2">
          <span>Title</span>
          <input
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
            placeholder="e.g. International checkout"
          />
        </label>
        <label className="field span-2">
          <span>Description</span>
          <textarea
            rows={3}
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
            placeholder="Outcome, target customer and business rationale."
          />
        </label>
        <label className="field">
          <span>Status</span>
          <select
            value={form.status}
            onChange={(event) => setForm({ ...form, status: event.target.value })}
          >
            <option>Open</option>
            <option>In Progress</option>
            <option>Done</option>
          </select>
        </label>
      </form>
    </Modal>
  );
}

function AssignModal({ item, sprints, onClose, onSaved }) {
  const { user } = useAuth();
  const { notify } = useToast();
  const [sprintId, setSprintId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!item) return;
    setSprintId(sprints.find((sprint) => sprint.status === 'Active')?.id?.toString() || '');
    setError('');
  }, [item, sprints]);

  if (!item) return null;
  const selected = sprints.find((sprint) => sprint.id === Number(sprintId));
  const projected = selected ? selected.scope_points + Number(item.story_points || 0) : 0;
  const overCapacity = selected ? projected > selected.capacity_points : false;
  const points = Number(item.story_points || 0);

  const submit = async () => {
    if (!selected) {
      setError('Choose a sprint.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const result = await api.post(`/backlog/${item.id}/assign`, { sprint_id: selected.id });
      if (result.warnings?.length) {
        notify(result.warnings.map((warning) => warning.message).join(' '), 'warning');
      } else {
        notify(result.message, 'success');
      }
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
      open
      title="Plan into sprint"
      subtitle={`${item.title} · ${item.story_points ?? 0} points`}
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
            disabled={saving || !selected || (overCapacity && user.role !== 'Scrum Master')}
          >
            {saving ? 'Assigning…' : overCapacity ? 'Assign with capacity override' : 'Assign to sprint'}
          </button>
        </>
      }
    >
      <div className="assign-body">
        {error && (
          <Alert tone="danger" title="Assignment blocked">
            {error}
            {item.dor_missing?.length > 0 && (
              <ul className="tight-list">
                {item.dor_missing.map((missing) => (
                  <li key={missing}>{missing}</li>
                ))}
              </ul>
            )}
          </Alert>
        )}

        {!item.dor_ready && item.item_type === 'Story' && (
          <Alert tone="warning" title="DoR gate will reject this story">
            Fix the missing Definition of Ready fields before planning it into a sprint.
          </Alert>
        )}

        <div className="sprint-choice-list">
          {sprints.length === 0 && (
            <EmptyState
              icon="sprint"
              title="No open sprints"
              message="Create a planned sprint before assigning work."
            />
          )}
          {sprints.map((sprint) => {
            const sprintProjected = sprint.scope_points + points;
            const sprintOver = sprintProjected > sprint.capacity_points;
            return (
              <button
                type="button"
                key={sprint.id}
                className={`sprint-choice ${Number(sprintId) === sprint.id ? 'is-selected' : ''}`}
                onClick={() => setSprintId(String(sprint.id))}
              >
                <div className="sprint-choice__top">
                  <div>
                    <strong>{sprint.name}</strong>
                    <span className="muted-text">
                      {formatDate(sprint.start_date, 'short')} – {formatDate(sprint.end_date, 'short')}
                    </span>
                  </div>
                  <Badge tone={statusTone(sprint.status)} dot>
                    {sprint.status}
                  </Badge>
                </div>
                <ProgressBar
                  value={sprintProjected}
                  max={sprint.capacity_points}
                  tone={sprintOver ? 'danger' : sprintProjected > sprint.capacity_points * 0.85 ? 'warning' : 'primary'}
                />
                <div className="sprint-choice__meta">
                  <span>
                    {sprint.scope_points} committed · {points} new · capacity {sprint.capacity_points}
                  </span>
                  {sprintOver && <span className="text-danger">Projected over-capacity</span>}
                </div>
              </button>
            );
          })}
        </div>

        {selected && overCapacity && (
          <Alert tone={user.role === 'Scrum Master' ? 'warning' : 'danger'} title="Capacity guardrail">
            {user.role === 'Scrum Master'
              ? 'You may deliberately over-commit as Scrum Master. The warning will be returned and surfaced.'
              : 'Only a Scrum Master can exceed sprint capacity. Ask the SM to make this decision explicitly.'}
          </Alert>
        )}
        {selected && !overCapacity && selected.scope_points + points > selected.capacity_points * 0.85 && (
          <Alert tone="warning" title="Close to capacity">
            This assignment leaves less than 15% capacity buffer for unplanned work.
          </Alert>
        )}
      </div>
    </Modal>
  );
}

export default function BacklogBoard() {
  const { user } = useAuth();
  const { notify } = useToast();
  const [epics, setEpics] = useState([]);
  const [items, setItems] = useState([]);
  const [sprints, setSprints] = useState([]);
  const [users, setUsers] = useState([]);
  const [recommendation, setRecommendation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [readiness, setReadiness] = useState('all');
  const [epicFilter, setEpicFilter] = useState('');
  const [placement, setPlacement] = useState('all');
  const [expanded, setExpanded] = useState(null);
  const [assignItem, setAssignItem] = useState(null);
  const [formItem, setFormItem] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [epicOpen, setEpicOpen] = useState(false);

  const canManage = ['Product Owner', 'Scrum Master'].includes(user?.role);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [epicData, backlogData, sprintData, userData, recData] = await Promise.all([
        api.get('/epics'),
        api.get('/backlog'),
        api.get('/sprints'),
        api.get('/auth/users'),
        api.get('/sprints/recommendation'),
      ]);
      setEpics(epicData.epics);
      setItems(backlogData.items);
      setSprints(sprintData.sprints);
      setUsers(userData.users);
      setRecommendation(recData);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const stories = useMemo(() => items.filter((item) => item.item_type === 'Story'), [items]);
  const readyStories = stories.filter((story) => story.dor_ready);
  const openSprints = sprints.filter((sprint) => sprint.status !== 'Completed');
  const activeSprint = sprints.find((sprint) => sprint.status === 'Active');

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return stories.filter((story) => {
      if (query && !`${story.title} ${story.description || ''}`.toLowerCase().includes(query)) return false;
      if (readiness === 'ready' && !story.dor_ready) return false;
      if (readiness === 'missing' && story.dor_ready) return false;
      if (readiness === 'carryover' && !story.carryover_reason) return false;
      if (epicFilter && String(story.epic_id) !== String(epicFilter)) return false;
      if (placement === 'backlog' && story.sprint_id) return false;
      if (placement === 'sprint' && !story.sprint_id) return false;
      return true;
    });
  }, [stories, search, readiness, epicFilter, placement]);

  const openCreate = () => {
    setFormItem(null);
    setFormOpen(true);
  };

  const openEdit = (item) => {
    setFormItem(item);
    setFormOpen(true);
  };

  if (loading && items.length === 0) {
    return (
      <div className="page">
        <Spinner label="Loading product backlog and DoR verdicts…" />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Product discovery"
        title="Product backlog & Definition of Ready"
        subtitle="Refine outcomes, inspect the DoR gate live, and only plan stories the server will accept."
        actions={
          canManage ? (
            <>
              <button type="button" className="btn btn--ghost" onClick={() => setEpicOpen(true)}>
                <Icon name="plus" size={16} /> New epic
              </button>
              <button type="button" className="btn btn--primary" onClick={openCreate}>
                <Icon name="plus" size={16} /> New story
              </button>
            </>
          ) : (
            <Badge tone="info">Developer view · planning actions are read-only</Badge>
          )
        }
      />

      <div className="stat-grid stat-grid--four">
        <div className="stat-card stat-card--primary">
          <div className="stat-card__top">
            <span className="stat-card__label">Stories in backlog</span>
            <span className="stat-card__icon"><Icon name="backlog" size={18} /></span>
          </div>
          <div className="stat-card__value">{stories.length}</div>
          <p className="stat-card__hint">{stories.filter((story) => !story.sprint_id).length} unplanned · {stories.filter((story) => story.sprint_id).length} in sprints</p>
        </div>
        <div className="stat-card stat-card--success">
          <div className="stat-card__top">
            <span className="stat-card__label">DoR ready</span>
            <span className="stat-card__icon"><Icon name="check" size={18} /></span>
          </div>
          <div className="stat-card__value">{readyStories.length}</div>
          <p className="stat-card__hint">{stories.length ? Math.round((readyStories.length / stories.length) * 100) : 0}% of stories are sprint-eligible</p>
        </div>
        <div className="stat-card stat-card--warning">
          <div className="stat-card__top">
            <span className="stat-card__label">Needs refinement</span>
            <span className="stat-card__icon"><Icon name="alert" size={18} /></span>
          </div>
          <div className="stat-card__value">{stories.length - readyStories.length}</div>
          <p className="stat-card__hint">Missing acceptance criteria, points or priority</p>
        </div>
        <div className="stat-card stat-card--danger">
          <div className="stat-card__top">
            <span className="stat-card__label">Blocked stories</span>
            <span className="stat-card__icon"><Icon name="blocker" size={18} /></span>
          </div>
          <div className="stat-card__value">{stories.filter((story) => story.is_blocked).length}</div>
          <p className="stat-card__hint">Open impediments attached to active work</p>
        </div>
      </div>

      <section className="epic-strip">
        <div className="section-heading">
          <div>
            <h2>Epics</h2>
            <p>Outcome themes linking backlog items to product strategy.</p>
          </div>
          <button
            type="button"
            className={`chip ${!epicFilter ? 'chip--active' : ''}`}
            onClick={() => setEpicFilter('')}
          >
            All epics
          </button>
        </div>
        <div className="epic-grid">
          {epics.map((epic) => (
            <button
              type="button"
              key={epic.id}
              className={`epic-card ${String(epicFilter) === String(epic.id) ? 'is-selected' : ''}`}
              onClick={() => setEpicFilter(String(epicFilter) === String(epic.id) ? '' : String(epic.id))}
            >
              <div className="epic-card__top">
                <span className="epic-card__icon"><Icon name="spark" size={16} /></span>
                <Badge tone={statusTone(epic.status)}>{epic.status}</Badge>
              </div>
              <strong>{epic.title}</strong>
              <p>{epic.description}</p>
              <div className="epic-card__meta">
                <span>{epic.story_count} stories</span>
                <span>{epic.done_stories} done</span>
                <span>{epic.total_points} pts</span>
              </div>
              <ProgressBar
                value={epic.done_stories}
                max={epic.story_count || 1}
                tone="success"
              />
            </button>
          ))}
          {epics.length === 0 && (
            <EmptyState icon="spark" title="No epics yet" message="Create an epic to organise the backlog." />
          )}
        </div>
      </section>

      <div className="backlog-layout">
        <section className="panel backlog-panel">
          <div className="panel__head panel__head--wrap">
            <div>
              <h2>Product backlog</h2>
              <p>{filtered.length} stories match the current filters · click a DoR badge to inspect the gate.</p>
            </div>
            <div className="toolbar">
              <div className="search-box">
                <Icon name="search" size={15} />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search stories…"
                  aria-label="Search stories"
                />
              </div>
              <select value={placement} onChange={(event) => setPlacement(event.target.value)} aria-label="Placement filter">
                <option value="all">All placements</option>
                <option value="backlog">Unplanned</option>
                <option value="sprint">In sprint</option>
              </select>
            </div>
          </div>

          <div className="filter-row">
            {[
              ['all', 'All', stories.length],
              ['ready', 'Ready', readyStories.length],
              ['missing', 'Needs refinement', stories.length - readyStories.length],
              ['carryover', 'Carryover', stories.filter((story) => story.carryover_reason).length],
            ].map(([value, label, count]) => (
              <button
                type="button"
                key={value}
                className={`chip ${readiness === value ? 'chip--active' : ''}`}
                onClick={() => setReadiness(value)}
              >
                {label}
                <span className="chip__count">{count}</span>
              </button>
            ))}
            {epicFilter && (
              <button type="button" className="chip chip--soft" onClick={() => setEpicFilter('')}>
                Epic: {epics.find((epic) => String(epic.id) === String(epicFilter))?.title}
                <Icon name="close" size={12} />
              </button>
            )}
          </div>

          <div className="table-wrap">
            <table className="data-table backlog-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Priority</th>
                  <th>Points</th>
                  <th>DoR</th>
                  <th>Sprint</th>
                  <th>Owner</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((story) => (
                  <StoryRow
                    key={story.id}
                    story={story}
                    expanded={expanded === story.id}
                    onToggle={() => setExpanded(expanded === story.id ? null : story.id)}
                    canManage={canManage}
                    onAssign={() => setAssignItem(story)}
                    onEdit={() => openEdit(story)}
                    onUnassign={async () => {
                      try {
                        await api.post(`/backlog/${story.id}/unassign`);
                        notify('Story returned to the product backlog.', 'success');
                        load();
                      } catch (error) {
                        notify(error.message, 'error');
                      }
                    }}
                  />
                ))}
              </tbody>
            </table>
            {filtered.length === 0 && (
              <EmptyState
                icon="backlog"
                title="No stories match"
                message="Adjust the filters, or create a new story to get started."
                action={
                  canManage ? (
                    <button type="button" className="btn btn--primary btn--sm" onClick={openCreate}>
                      <Icon name="plus" size={14} /> New story
                    </button>
                  ) : null
                }
              />
            )}
          </div>
        </section>

        <aside className="backlog-side">
          <section className="panel capacity-panel">
            <div className="panel__head">
              <div>
                <h2>Capacity radar</h2>
                <p>Server-enforced commitment guardrail.</p>
              </div>
              <span className="capacity-badge"><Icon name="shield" size={14} /> armed</span>
            </div>
            <div className="capacity-list">
              {openSprints.map((sprint) => {
                const over = sprint.scope_points > sprint.capacity_points;
                return (
                  <div className="capacity-item" key={sprint.id}>
                    <div className="capacity-item__top">
                      <div>
                        <strong>{sprint.name}</strong>
                        <small>
                          {sprint.status} · {sprint.committed} committed
                        </small>
                      </div>
                      <span className={over ? 'text-danger' : 'text-muted'}>
                        {sprint.scope_points} / {sprint.capacity_points}
                      </span>
                    </div>
                    <ProgressBar
                      value={sprint.scope_points}
                      max={sprint.capacity_points}
                      tone={over ? 'danger' : 'primary'}
                    />
                  </div>
                );
              })}
              {openSprints.length === 0 && <p className="muted-text">No planned or active sprint.</p>}
            </div>
            {recommendation && (
              <div className="recommendation-note">
                <span className="recommendation-note__icon"><Icon name="analytics" size={16} /></span>
                <div>
                  <strong>3-sprint velocity: {recommendation.average_velocity} pts</strong>
                  <p>Recommended next capacity: {recommendation.recommended_capacity} points.</p>
                </div>
              </div>
            )}
            {activeSprint && (
              <div className="capacity-footnote">
                <Icon name="clock" size={14} /> {activeSprint.name} has {activeSprint.days_remaining} days remaining.
              </div>
            )}
          </section>

          <section className="panel guide-panel">
            <h3>Definition of Ready</h3>
            <p>Every story crossing into a sprint is re-validated by the API.</p>
            <ul className="check-list">
              <li><Icon name="check" size={14} /> Acceptance criteria are non-empty</li>
              <li><Icon name="check" size={14} /> Estimate is 1, 2, 3, 5, 8 or 13</li>
              <li><Icon name="check" size={14} /> Priority is explicitly set</li>
            </ul>
            <div className="guide-panel__note">
              <Icon name="alert" size={15} />
              <span>Failures return HTTP 400 with the exact missing criteria.</span>
            </div>
          </section>
        </aside>
      </div>

      <ItemFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        item={formItem}
        epics={epics}
        stories={stories}
        users={users}
        onSaved={load}
      />
      <EpicModal open={epicOpen} onClose={() => setEpicOpen(false)} onSaved={load} />
      <AssignModal
        item={assignItem}
        sprints={openSprints}
        onClose={() => setAssignItem(null)}
        onSaved={load}
      />
    </div>
  );
}

function StoryRow({ story, expanded, onToggle, canManage, onAssign, onEdit, onUnassign }) {
  const inCompletedSprint = story.sprint_status === 'Completed';
  return (
    <>
      <tr className={story.is_blocked ? 'is-blocked' : ''}>
        <td>
          <div className="item-cell">
            <span className={`type-tag type-tag--${story.item_type.toLowerCase()}`}>
              {story.item_type === 'Story' ? 'S' : 'T'}
            </span>
            <div className="item-cell__main">
              <button type="button" className="link-title" onClick={onToggle}>
                {story.title}
              </button>
              <div className="item-cell__meta">
                <span>#{story.id}</span>
                {story.epic_title && <span>{story.epic_title}</span>}
                {story.subtask_count > 0 && <span>{story.subtask_count} subtasks</span>}
                {story.carryover_reason && (
                  <Badge tone="warning" className="mini-badge">Carryover · {story.carryover_reason}</Badge>
                )}
                {story.is_blocked && (
                  <Badge tone="danger" className="mini-badge">
                    <Icon name="blocker" size={11} /> Blocked
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </td>
        <td>
          {story.priority ? (
            <Badge tone={statusTone(story.priority)}>{story.priority}</Badge>
          ) : (
            <span className="text-danger small">Missing</span>
          )}
        </td>
        <td>
          {story.story_points ? (
            <span className="points-pill">{story.story_points}</span>
          ) : (
            <span className="text-danger small">—</span>
          )}
        </td>
        <td>
          <button
            type="button"
            className={`dor-badge ${story.dor_ready ? 'dor-badge--ready' : 'dor-badge--missing'}`}
            onClick={onToggle}
          >
            <Icon name={story.dor_ready ? 'check' : 'alert'} size={13} />
            {story.dor_ready ? 'Ready' : `${story.dor_missing.length} missing`}
          </button>
        </td>
        <td>
          {story.sprint_name ? (
            <span className={`sprint-tag ${story.sprint_status === 'Active' ? 'sprint-tag--active' : ''}`}>
              {story.sprint_name}
            </span>
          ) : (
            <span className="muted-text">Unplanned</span>
          )}
        </td>
        <td>
          {story.assignee_name ? (
            <span className="assignee-cell">
              <Avatar initials={story.assignee_initials} name={story.assignee_name} size="xs" />
              <span>{story.assignee_name}</span>
            </span>
          ) : (
            <span className="muted-text">—</span>
          )}
        </td>
        <td>
          <div className="row-actions">
            {canManage && !inCompletedSprint && (
              <>
                {story.sprint_id ? (
                  story.status !== 'Done' && (
                    <button type="button" className="btn btn--ghost btn--xs" onClick={onUnassign}>
                      Remove
                    </button>
                  )
                ) : (
                  <button type="button" className="btn btn--subtle btn--xs" onClick={onAssign}>
                    Plan
                  </button>
                )}
                <button type="button" className="icon-btn icon-btn--soft" onClick={onEdit} title="Refine item">
                  <Icon name="spark" size={14} />
                </button>
              </>
            )}
          </div>
        </td>
      </tr>
      {expanded && (
        <tr className="dor-detail-row">
          <td colSpan={7}>
            <div className="dor-detail">
              <div className="dor-detail__head">
                <div>
                  <span className="eyebrow">DoR inspector</span>
                  <strong>{story.title}</strong>
                </div>
                <Badge tone={story.dor_ready ? 'success' : 'danger'} dot>
                  {story.dor_ready ? 'Sprint eligible' : 'Sprint blocked'}
                </Badge>
              </div>
              <div className="dor-detail__grid">
                <div>
                  <h4>Gate checks</h4>
                  <DorChecks dor={story.dor} />
                </div>
                <div>
                  <h4>Acceptance criteria</h4>
                  <p className="dor-detail__ac">
                    {story.acceptance_criteria || <span className="text-danger">No acceptance criteria captured.</span>}
                  </p>
                </div>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
