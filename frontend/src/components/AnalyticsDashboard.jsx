import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import {
  Badge,
  EmptyState,
  Icon,
  PageHeader,
  ProgressBar,
  Spinner,
  StatCard,
  formatDate,
  formatDateTime,
} from './ui.jsx';

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <strong>{label}</strong>
      {payload.map((entry) => (
        <div key={entry.dataKey || entry.name} className="chart-tooltip__row">
          <span className="chart-tooltip__dot" style={{ background: entry.color }} />
          <span>{entry.name}</span>
          <strong>{entry.value ?? '—'}{entry.dataKey === 'hours' ? 'h' : entry.dataKey === 'reliability' ? '%' : ''}</strong>
        </div>
      ))}
    </div>
  );
}

function shortSprintName(name) {
  return (name || '').replace('Sprint ', 'S').split(' - ')[0];
}

export default function AnalyticsDashboard() {
  const { notify } = useToast();
  const [summary, setSummary] = useState(null);
  const [velocity, setVelocity] = useState(null);
  const [flow, setFlow] = useState(null);
  const [overrides, setOverrides] = useState({ total: 0, items: [] });
  const [sprints, setSprints] = useState([]);
  const [burndown, setBurndown] = useState(null);
  const [selectedSprintId, setSelectedSprintId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [burndownLoading, setBurndownLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      const [summaryData, velocityData, flowData, overrideData, sprintData] = await Promise.all([
        api.get('/analytics/summary'),
        api.get('/analytics/velocity'),
        api.get('/analytics/flow'),
        api.get('/analytics/wip-overrides'),
        api.get('/sprints'),
      ]);
      setSummary(summaryData);
      setVelocity(velocityData);
      setFlow(flowData);
      setOverrides(overrideData);
      setSprints(sprintData.sprints);
      setSelectedSprintId((current) => {
        if (current && sprintData.sprints.some((sprint) => sprint.id === current)) return current;
        return (
          sprintData.sprints.find((sprint) => sprint.status === 'Active')?.id ||
          sprintData.sprints.find((sprint) => sprint.status === 'Completed')?.id ||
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

  useEffect(() => {
    if (!selectedSprintId) return;
    let cancelled = false;
    setBurndownLoading(true);
    api
      .get(`/analytics/burndown?sprint_id=${selectedSprintId}`)
      .then((data) => {
        if (!cancelled) setBurndown(data);
      })
      .catch((error) => {
        if (!cancelled) notify(error.message, 'error');
      })
      .finally(() => {
        if (!cancelled) setBurndownLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSprintId, notify]);

  const velocityChartData = useMemo(
    () =>
      (velocity?.sprints || []).map((sprint) => ({
        name: shortSprintName(sprint.name),
        fullName: sprint.name,
        committed: sprint.committed,
        completed: sprint.completed,
        status: sprint.status,
      })),
    [velocity],
  );

  const flowChartData = useMemo(
    () => [
      { name: 'Cycle time', hours: flow?.avg_cycle_hours || 0 },
      { name: 'Code review', hours: flow?.avg_code_review_hours || 0 },
    ],
    [flow],
  );

  const todayLabel =
    burndown?.today_index !== null && burndown?.today_index !== undefined
      ? burndown.days[burndown.today_index]?.label
      : null;

  if (loading && !summary) {
    return (
      <div className="page">
        <Spinner label="Computing burndown, velocity and flow metrics…" />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Scrum Master lens"
        title="Delivery analytics that tell the truth"
        subtitle="Every metric is derived from status_history — not manual status reports."
        actions={
          <button type="button" className="btn btn--ghost" onClick={load}>
            <Icon name="refresh" size={15} /> Refresh metrics
          </button>
        }
      />

      <div className="stat-grid stat-grid--four">
        <StatCard
          label="Average cycle time"
          value={flow?.avg_cycle_hours ?? 0}
          suffix="h"
          hint={`In Progress → Done · ${flow?.cycle_samples ?? 0} completed stories sampled`}
          icon="clock"
          tone="primary"
        />
        <StatCard
          label="Commitment reliability"
          value={summary?.flow?.commitment_reliability ?? 0}
          suffix="%"
          hint="Completed vs committed across closed sprints"
          icon="check"
          tone="success"
        />
        <StatCard
          label="WIP overrides"
          value={summary?.wip_overrides?.total ?? 0}
          hint="Audited Scrum Master exceptions"
          icon="shield"
          tone="violet"
        />
        <StatCard
          label="Rolling velocity"
          value={summary?.average_velocity ?? 0}
          suffix="pts"
          hint="Average of the last three completed sprints"
          icon="analytics"
          tone="teal"
        />
      </div>

      <div className="signal-strip">
        <div>
          <span><Icon name="blocker" size={15} /> Open blockers</span>
          <strong>{summary?.impediments?.open ?? 0}</strong>
        </div>
        <div className={summary?.impediments?.sla_breached ? 'signal-strip__alert' : ''}>
          <span><Icon name="alert" size={15} /> SLA breaches</span>
          <strong>{summary?.impediments?.sla_breached ?? 0}</strong>
        </div>
        <div>
          <span><Icon name="backlog" size={15} /> Ready backlog</span>
          <strong>{summary?.backlog?.ready ?? 0} / {summary?.backlog?.stories ?? 0}</strong>
        </div>
        <div>
          <span><Icon name="flag" size={15} /> Carryover tagged</span>
          <strong>{summary?.backlog?.carryover ?? 0}</strong>
        </div>
        <div>
          <span><Icon name="sprint" size={15} /> Active sprint</span>
          <strong>{summary?.active_sprint?.name || 'None'}</strong>
        </div>
      </div>

      <div className="analytics-grid">
        <section className="panel chart-panel chart-panel--wide">
          <div className="panel__head panel__head--wrap">
            <div>
              <h2>Sprint burndown</h2>
              <p>Ideal remaining points vs actual remaining points, reconstructed from status history.</p>
            </div>
            <label className="select-inline">
              <span>Sprint</span>
              <select
                value={selectedSprintId || ''}
                onChange={(event) => setSelectedSprintId(Number(event.target.value))}
              >
                {sprints.map((sprint) => (
                  <option key={sprint.id} value={sprint.id}>
                    {sprint.name} · {sprint.status}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {burndown && (
            <>
              <div className="chart-metrics">
                <span><small>Committed</small><strong>{burndown.committed} pts</strong></span>
                <span><small>Completed</small><strong>{burndown.completed} pts</strong></span>
                <span><small>Remaining today</small><strong>{burndown.remaining ?? '—'} pts</strong></span>
                <span><small>Sprint window</small><strong>{burndown.total_days} days</strong></span>
                <Badge tone={burndown.sprint.status === 'Active' ? 'success' : 'violet'}>
                  {burndown.sprint.status}
                </Badge>
              </div>
              <div className="chart-box">
                <ResponsiveContainer width="100%" height={310}>
                  <LineChart data={burndown.days} margin={{ top: 8, right: 18, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="4 6" stroke="#2b2340" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#a89cc4' }}
                      tickLine={false}
                      axisLine={{ stroke: '#2b2340' }}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#a89cc4' }}
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip content={<ChartTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line
                      type="monotone"
                      dataKey="ideal"
                      name="Ideal remaining"
                      stroke="#6f6388"
                      strokeDasharray="6 6"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="actual"
                      name="Actual remaining"
                      stroke="#f4d44d"
                      strokeWidth={2.6}
                      dot={{ r: 2.5, fill: '#f4d44d' }}
                      activeDot={{ r: 5, fill: '#ffe98a' }}
                      connectNulls={false}
                    />
                    {todayLabel && (
                      <ReferenceLine
                        x={todayLabel}
                        stroke="#c7b6ff"
                        strokeDasharray="3 3"
                        label={{ value: 'Today', position: 'insideTopRight', fill: '#c7b6ff', fontSize: 10 }}
                      />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
          {!burndown && !burndownLoading && (
            <EmptyState icon="analytics" title="No burndown data" message="Select a sprint with committed scope." />
          )}
          {burndownLoading && <div className="chart-loading"><span className="spinner" /></div>}
        </section>

        <section className="panel chart-panel">
          <div className="panel__head">
            <div>
              <h2>Velocity</h2>
              <p>Committed vs completed points by sprint.</p>
            </div>
            <Badge tone="success">{velocity?.average_last_3 ?? 0} avg</Badge>
          </div>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height={310}>
              <BarChart data={velocityChartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} barGap={4}>
                <CartesianGrid strokeDasharray="4 6" stroke="#2b2340" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#a89cc4' }}
                  tickLine={false}
                  axisLine={{ stroke: '#2b2340' }}
                />
                <YAxis tick={{ fontSize: 11, fill: '#a89cc4' }} tickLine={false} axisLine={false} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(199, 182, 255, 0.06)' }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="committed" name="Committed" fill="#4a3e6b" radius={[5, 5, 0, 0]} maxBarSize={22} />
                <Bar dataKey="completed" name="Completed" fill="#f4d44d" radius={[5, 5, 0, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="chart-footnote">
            <Icon name="spark" size={14} />
            <span>
              Recommended next capacity: <strong>{velocity?.average_last_3 ?? 0} pts</strong> based on the last
              three closed sprints.
            </span>
          </div>
        </section>

        <section className="panel chart-panel">
          <div className="panel__head">
            <div>
              <h2>Where delivery time goes</h2>
              <p>Cycle time vs the code review bottleneck.</p>
            </div>
            <Badge tone="violet">{flow?.review_samples ?? 0} reviewed</Badge>
          </div>
          <div className="chart-box chart-box--short">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart
                data={flowChartData}
                layout="vertical"
                margin={{ top: 6, right: 30, left: 12, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="4 6" stroke="#e7eaf2" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#7a8299' }} axisLine={false} tickLine={false} />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={82}
                  tick={{ fontSize: 12, fill: '#475467' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(79, 70, 229, 0.05)' }} />
                <Bar dataKey="hours" name="Hours" fill="#4f46e5" radius={[0, 7, 7, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flow-highlights">
            <div>
              <small>Average cycle</small>
              <strong>{flow?.avg_cycle_hours ?? 0}h</strong>
            </div>
            <div>
              <small>Code review wait</small>
              <strong>{flow?.avg_code_review_hours ?? 0}h</strong>
            </div>
            <div>
              <small>Review share</small>
              <strong>
                {flow?.avg_cycle_hours
                  ? Math.round((flow.avg_code_review_hours / flow.avg_cycle_hours) * 100)
                  : 0}%
              </strong>
            </div>
          </div>
        </section>

        <section className="panel chart-panel">
          <div className="panel__head">
            <div>
              <h2>Commitment reliability</h2>
              <p>Completed points as a share of the start-of-sprint commitment.</p>
            </div>
            <Badge tone="success">{flow?.commitment_reliability ?? 0}% overall</Badge>
          </div>
          <div className="reliability-list">
            {(flow?.reliability_by_sprint || []).map((sprint) => (
              <div className="reliability-row" key={sprint.sprint_id}>
                <div className="reliability-row__head">
                  <strong>{sprint.name}</strong>
                  <span>{sprint.reliability}%</span>
                </div>
                <ProgressBar
                  value={sprint.completed}
                  max={sprint.committed || 1}
                  tone={sprint.reliability >= 90 ? 'success' : sprint.reliability >= 75 ? 'warning' : 'danger'}
                />
                <small>{sprint.completed} of {sprint.committed} points</small>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="analytics-lower">
        <section className="panel override-audit">
          <div className="panel__head">
            <div>
              <h2>WIP override audit</h2>
              <p>Every exception is visible, attributable and reasoned.</p>
            </div>
            <Badge tone="violet">{overrides.total} total</Badge>
          </div>
          {overrides.items?.length === 0 ? (
            <EmptyState icon="shield" title="No overrides" message="The team has not needed to exceed WIP limits." />
          ) : (
            <div className="table-wrap">
              <table className="data-table compact-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Sprint</th>
                    <th>Column</th>
                    <th>Reason</th>
                    <th>Overridden by</th>
                  </tr>
                </thead>
                <tbody>
                  {overrides.items.map((override) => (
                    <tr key={override.id}>
                      <td>{formatDateTime(override.created_at)}</td>
                      <td>{override.sprint_name || '—'}</td>
                      <td><Badge tone="violet">{override.column_name}</Badge></td>
                      <td className="reason-cell">{override.reason}</td>
                      <td>{override.overridden_by_name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel__head">
            <div>
              <h2>Slowest stories by cycle time</h2>
              <p>In Progress → Done hours, for flow retrospectives.</p>
            </div>
          </div>
          <div className="cycle-list">
            {(flow?.items || []).slice(0, 7).map((item) => (
              <div className="cycle-row" key={item.item_id}>
                <div>
                  <strong>{item.title}</strong>
                  <span>#{item.item_id} · {item.points} pts</span>
                </div>
                <div className="cycle-row__stats">
                  <span>{item.cycle_hours}h cycle</span>
                  <span>{item.code_review_hours ?? '—'}h review</span>
                </div>
              </div>
            ))}
            {(flow?.items || []).length === 0 && (
              <EmptyState icon="clock" title="No cycle data yet" message="Move stories through In Progress to Done." />
            )}
          </div>
        </section>
      </div>

      <div className="analytics-note">
        <Icon name="shield" size={17} />
        <p>
          Burndown uses the first Done transition per story within its sprint window. Cycle time uses the first
          In Progress transition to Done. Reliability uses committed points snapshotted at sprint start, so late
          scope additions cannot flatter the metric.
        </p>
      </div>
    </div>
  );
}
