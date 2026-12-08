import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import {
  Alert,
  Avatar,
  Badge,
  EmptyState,
  Icon,
  Modal,
  PageHeader,
  Spinner,
  formatDateTime,
  formatDuration,
  statusTone,
  useNow,
} from './ui.jsx';

function hoursBetween(start, end) {
  if (!start) return 0;
  return Math.max(0, (end - new Date(start).getTime()) / 3600000);
}

function LogBlockerModal({ open, onClose, stories, onSaved }) {
  const { notify } = useToast();
  const activeStories = stories.filter((story) => story.sprint_status === 'Active');
  const initialItem = activeStories[0]?.id || stories[0]?.id || '';
  const [form, setForm] = useState({ item_id: initialItem, severity: 'Medium', description: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      const active = stories.find((story) => story.sprint_status === 'Active') || stories[0];
      setForm({ item_id: active?.id || '', severity: 'Medium', description: '' });
      setError('');
    }
  }, [open, stories]);

  const selected = stories.find((story) => story.id === Number(form.item_id));

  const submit = async (event) => {
    event.preventDefault();
    if (!form.item_id) {
      setError('Select the story this blocker affects.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.post('/impediments', {
        item_id: Number(form.item_id),
        description: form.description,
        severity: form.severity,
      });
      notify('Impediment logged. The 24h SLA timer starts now.', 'success');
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
      title="Log an impediment"
      subtitle="A blocker on a story's critical path, not a general task."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="blocker-form" className="btn btn--primary" disabled={saving}>
            {saving ? 'Logging…' : 'Log blocker'}
          </button>
        </>
      }
    >
      <form id="blocker-form" className="form-grid" onSubmit={submit}>
        {error && (
          <div className="span-2">
            <Alert tone="danger" title="Could not log impediment">{error}</Alert>
          </div>
        )}
        <label className="field span-2">
          <span>Affected story</span>
          <select
            value={form.item_id}
            onChange={(event) => setForm({ ...form, item_id: event.target.value })}
          >
            <option value="">Select a story</option>
            {stories.map((story) => (
              <option key={story.id} value={story.id}>
                #{story.id} · {story.title}
                {story.sprint_name ? ` · ${story.sprint_name}` : ' · Backlog'}
              </option>
            ))}
          </select>
        </label>
        {selected && (
          <div className="span-2">
            <div className="scope-preview">
              <div>
                <small>Sprint</small>
                <strong>{selected.sprint_name || 'Unplanned'}</strong>
              </div>
              <div>
                <small>Owner</small>
                <strong>{selected.assignee_name || 'Unassigned'}</strong>
              </div>
              <div>
                <small>Status</small>
                <strong>{selected.status}</strong>
              </div>
            </div>
          </div>
        )}
        <label className="field">
          <span>Severity</span>
          <select
            value={form.severity}
            onChange={(event) => setForm({ ...form, severity: event.target.value })}
          >
            <option>Low</option>
            <option>Medium</option>
            <option>Critical</option>
          </select>
        </label>
        <div className="field">
          <span>SLA policy</span>
          <div className="inline-hint"><Icon name="clock" size={15} /> Breach after 24h open</div>
        </div>
        <label className="field span-2">
          <span>What is blocking delivery?</span>
          <textarea
            rows={4}
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
            placeholder="Be specific about the external dependency, environment failure or decision needed."
            required
          />
        </label>
      </form>
    </Modal>
  );
}

export default function ImpedimentPanel() {
  const { notify } = useToast();
  const [impediments, setImpediments] = useState([]);
  const [summary, setSummary] = useState({ open: 0, resolved: 0, sla_breached: 0 });
  const [stories, setStories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('open');
  const [logOpen, setLogOpen] = useState(false);
  const now = useNow(20000);

  const load = useCallback(async () => {
    try {
      const [impedimentData, storyData] = await Promise.all([
        api.get('/impediments'),
        api.get('/backlog?item_type=Story'),
      ]);
      setImpediments(impedimentData.impediments || []);
      setSummary(impedimentData.summary || { open: 0, resolved: 0, sla_breached: 0 });
      setStories(storyData.items || []);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const resolve = async (impediment) => {
    try {
      await api.patch(`/impediments/${impediment.id}/resolve`);
      notify('Impediment resolved. SLA clock stopped.', 'success');
      load();
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  const filtered = useMemo(() => {
    return impediments
      .filter((impediment) => {
        if (filter === 'open') return impediment.status === 'Open';
        if (filter === 'breached') return impediment.sla_breached;
        return true;
      })
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'Open' ? -1 : 1;
        if (a.status === 'Resolved') return new Date(b.created_at) - new Date(a.created_at);
        return new Date(a.created_at) - new Date(b.created_at);
      });
  }, [impediments, filter]);

  const oldestOpen = useMemo(() => {
    const open = impediments.filter((impediment) => impediment.status === 'Open');
    if (open.length === 0) return 0;
    return Math.max(...open.map((impediment) => hoursBetween(impediment.created_at, now)));
  }, [impediments, now]);

  if (loading) {
    return (
      <div className="page">
        <Spinner label="Calculating impediment ages and SLA status…" />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Blocked flow"
        title="Impediment & SLA tracker"
        subtitle="Live aging timers make invisible delivery drag visible and escalatable."
        actions={
          <button type="button" className="btn btn--primary" onClick={() => setLogOpen(true)}>
            <Icon name="plus" size={16} /> Log impediment
          </button>
        }
      />

      <div className="stat-grid stat-grid--four">
        <div className="stat-card stat-card--primary">
          <div className="stat-card__top">
            <span className="stat-card__label">Open blockers</span>
            <span className="stat-card__icon"><Icon name="blocker" size={18} /></span>
          </div>
          <div className="stat-card__value">{summary.open}</div>
          <p className="stat-card__hint">Currently reducing team flow</p>
        </div>
        <div className="stat-card stat-card--danger">
          <div className="stat-card__top">
            <span className="stat-card__label">SLA breached</span>
            <span className="stat-card__icon"><Icon name="alert" size={18} /></span>
          </div>
          <div className="stat-card__value">{summary.sla_breached}</div>
          <p className="stat-card__hint">Open longer than 24 hours</p>
        </div>
        <div className="stat-card stat-card--success">
          <div className="stat-card__top">
            <span className="stat-card__label">Resolved</span>
            <span className="stat-card__icon"><Icon name="check" size={18} /></span>
          </div>
          <div className="stat-card__value">{summary.resolved}</div>
          <p className="stat-card__hint">Historical blockers retained for learning</p>
        </div>
        <div className="stat-card stat-card--warning">
          <div className="stat-card__top">
            <span className="stat-card__label">Oldest open age</span>
            <span className="stat-card__icon"><Icon name="clock" size={18} /></span>
          </div>
          <div className="stat-card__value">{formatDuration(oldestOpen)}</div>
          <p className="stat-card__hint">Live calculation across open blockers</p>
        </div>
      </div>

      {summary.sla_breached > 0 && (
        <Alert tone="danger" title="SLA breach requires escalation">
          {summary.sla_breached} open impediment{summary.sla_breached > 1 ? 's have' : ' has'} exceeded the 24-hour
          policy. The Scrum Master should escalate, re-plan or reduce WIP.
        </Alert>
      )}

      <div className="impediment-layout">
        <section className="panel">
          <div className="panel__head panel__head--wrap">
            <div>
              <h2>Impediment register</h2>
              <p>Timers update every 20 seconds from server timestamps.</p>
            </div>
            <div className="filter-row filter-row--tight">
              {[
                ['open', 'Open', summary.open],
                ['breached', 'SLA breached', summary.sla_breached],
                ['all', 'All', impediments.length],
              ].map(([value, label, count]) => (
                <button
                  type="button"
                  key={value}
                  className={`chip chip--small ${filter === value ? 'chip--active' : ''}`}
                  onClick={() => setFilter(value)}
                >
                  {label} <span className="chip__count">{count}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="impediment-list">
            {filtered.map((impediment) => {
              const end = impediment.resolved_at ? new Date(impediment.resolved_at).getTime() : now;
              const age = hoursBetween(impediment.created_at, end);
              const isOpen = impediment.status === 'Open';
              const breached = isOpen && age > 24;
              return (
                <article
                  key={impediment.id}
                  className={`impediment-card ${breached ? 'impediment-card--breached' : ''} ${!isOpen ? 'impediment-card--resolved' : ''}`}
                >
                  <div className="impediment-card__rail" />
                  <div className="impediment-card__body">
                    <div className="impediment-card__top">
                      <div className="impediment-card__title">
                        <Badge tone={statusTone(impediment.severity)} dot>{impediment.severity}</Badge>
                        <strong>{impediment.item_title || 'Sprint-level blocker'}</strong>
                        {isOpen ? (
                          <Badge tone={breached ? 'danger' : 'warning'}>
                            <Icon name="clock" size={11} /> {formatDuration(age)} open
                          </Badge>
                        ) : (
                          <Badge tone="success">Resolved</Badge>
                        )}
                      </div>
                      <span className="impediment-card__sla">
                        {isOpen
                          ? breached
                            ? <span className="text-danger">SLA breached by {formatDuration(age - 24)}</span>
                            : <span>{formatDuration(24 - age)} until SLA</span>
                          : `Closed in ${formatDuration(age)}`}
                      </span>
                    </div>

                    <p className="impediment-card__description">{impediment.description}</p>

                    <div className="impediment-card__meta">
                      <span>
                        <Avatar initials={impediment.raised_by_initials} name={impediment.raised_by_name} size="xs" />
                        {impediment.raised_by_name} · {impediment.raised_by_role}
                      </span>
                      <span>{impediment.sprint_name || 'No sprint'}</span>
                      <span>Raised {formatDateTime(impediment.created_at)}</span>
                      {impediment.resolved_at && <span>Resolved {formatDateTime(impediment.resolved_at)}</span>}
                    </div>
                  </div>
                  <div className="impediment-card__actions">
                    {isOpen ? (
                      <button type="button" className="btn btn--success btn--sm" onClick={() => resolve(impediment)}>
                        <Icon name="check" size={14} /> Resolve
                      </button>
                    ) : (
                      <span className="muted-text small">SLA clock stopped</span>
                    )}
                  </div>
                </article>
              );
            })}
            {filtered.length === 0 && (
              <EmptyState
                icon="blocker"
                title="Nothing here"
                message={
                  filter === 'breached'
                    ? 'No impediments are beyond the 24h SLA. Good flow.'
                    : 'No impediments match this filter.'
                }
              />
            )}
          </div>
        </section>

        <aside className="impediment-side">
          <section className="panel sla-panel">
            <span className="sla-panel__icon"><Icon name="clock" size={20} /></span>
            <h3>24-hour SLA policy</h3>
            <p>
              The API calculates <code>hours_open</code> on every read. Any open blocker older than 24 hours
              returns <code>sla_breached = true</code>.
            </p>
            <div className="sla-scale">
              <div><span>0h</span><span>Raised</span></div>
              <div className="sla-scale__track">
                <span style={{ width: `${Math.min(100, (oldestOpen / 24) * 100)}%` }} />
              </div>
              <div><span>24h</span><span>SLA</span></div>
              <div className="sla-scale__now">Oldest: {formatDuration(oldestOpen)}</div>
            </div>
          </section>

          <section className="panel guide-panel">
            <h3>When to log a blocker</h3>
            <ul className="check-list check-list--plain">
              <li><Icon name="alert" size={14} /> Waiting on an external team or vendor</li>
              <li><Icon name="alert" size={14} /> Environment or access failure</li>
              <li><Icon name="alert" size={14} /> A decision is blocking implementation</li>
              <li><Icon name="alert" size={14} /> Dependency not delivered as agreed</li>
            </ul>
            <div className="guide-panel__note">
              <Icon name="shield" size={15} />
              <span>Resolution timestamps feed cycle-time and flow analysis.</span>
            </div>
          </section>
        </aside>
      </div>

      <LogBlockerModal
        open={logOpen}
        onClose={() => setLogOpen(false)}
        stories={stories}
        onSaved={load}
      />
    </div>
  );
}
