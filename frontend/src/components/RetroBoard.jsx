import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import {
  Avatar,
  Badge,
  EmptyState,
  Icon,
  PageHeader,
  Spinner,
  formatDate,
  formatDateTime,
  statusTone,
} from './ui.jsx';

const CATEGORIES = [
  {
    name: 'Went Well',
    tone: 'success',
    icon: 'check',
    hint: 'Reinforce the behaviours that created flow.',
    placeholder: 'What worked that we should repeat?',
  },
  {
    name: 'Needs Improvement',
    tone: 'warning',
    icon: 'alert',
    hint: 'Name the friction, not the person.',
    placeholder: 'Where did the system slow us down?',
  },
  {
    name: 'Action Item',
    tone: 'violet',
    icon: 'spark',
    hint: 'Convert good intentions into planned work.',
    placeholder: 'What concrete experiment will we run next?',
  },
];

export default function RetroBoard() {
  const { user } = useAuth();
  const { notify } = useToast();
  const [sprints, setSprints] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [retro, setRetro] = useState(null);
  const [loading, setLoading] = useState(true);
  const [retroLoading, setRetroLoading] = useState(false);
  const [drafts, setDrafts] = useState({ 'Went Well': '', 'Needs Improvement': '', 'Action Item': '' });
  const [adding, setAdding] = useState(null);
  const [converting, setConverting] = useState(null);

  const canConvert = ['Product Owner', 'Scrum Master'].includes(user?.role);

  const loadSprints = useCallback(async () => {
    try {
      const data = await api.get('/sprints');
      const eligible = data.sprints.filter((sprint) => sprint.status !== 'Planned');
      setSprints(eligible);
      setSelectedId((current) => {
        if (current && eligible.some((sprint) => sprint.id === current)) return current;
        return (
          eligible.find((sprint) => sprint.status === 'Completed')?.id ||
          eligible.find((sprint) => sprint.status === 'Active')?.id ||
          eligible[0]?.id ||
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
    loadSprints();
  }, [loadSprints]);

  const loadRetro = useCallback(
    async (id) => {
      if (!id) {
        setRetro(null);
        return;
      }
      setRetroLoading(true);
      try {
        const data = await api.get(`/retrospectives?sprint_id=${id}`);
        setRetro(data);
      } catch (error) {
        notify(error.message, 'error');
      } finally {
        setRetroLoading(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    loadRetro(selectedId);
  }, [selectedId, loadRetro]);

  const addCard = async (category) => {
    const content = drafts[category].trim();
    if (!content) return;
    setAdding(category);
    try {
      await api.post('/retrospectives', {
        sprint_id: selectedId,
        category,
        content,
      });
      setDrafts((current) => ({ ...current, [category]: '' }));
      notify('Retro card added.', 'success');
      await loadRetro(selectedId);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setAdding(null);
    }
  };

  const convert = async (card) => {
    setConverting(card.id);
    try {
      const result = await api.post(`/retrospectives/${card.id}/convert`, {});
      notify(result.message, 'success');
      await loadRetro(selectedId);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setConverting(null);
    }
  };

  const cards = retro?.cards || [];
  const byCategory = useMemo(() => {
    const map = { 'Went Well': [], 'Needs Improvement': [], 'Action Item': [] };
    cards.forEach((card) => {
      if (map[card.category]) map[card.category].push(card);
    });
    return map;
  }, [cards]);

  const actionItems = byCategory['Action Item'];
  const converted = actionItems.filter((card) => card.converted_to_item_id).length;
  const selectedSprint = sprints.find((sprint) => sprint.id === selectedId) || retro?.sprint;

  if (loading) {
    return (
      <div className="page">
        <Spinner label="Loading retrospective history…" />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Inspect & adapt"
        title="Retrospective board"
        subtitle="Capture the truth, then turn one improvement into a real backlog story."
        actions={
          <label className="select-inline">
            <span>Sprint</span>
            <select value={selectedId || ''} onChange={(event) => setSelectedId(Number(event.target.value))}>
              {sprints.map((sprint) => (
                <option key={sprint.id} value={sprint.id}>
                  {sprint.name} · {sprint.status}
                </option>
              ))}
            </select>
          </label>
        }
      />

      <div className="stat-grid stat-grid--four">
        <div className="stat-card stat-card--success">
          <div className="stat-card__top">
            <span className="stat-card__label">Went well</span>
            <span className="stat-card__icon"><Icon name="check" size={18} /></span>
          </div>
          <div className="stat-card__value">{byCategory['Went Well'].length}</div>
          <p className="stat-card__hint">Reinforce these system conditions</p>
        </div>
        <div className="stat-card stat-card--warning">
          <div className="stat-card__top">
            <span className="stat-card__label">Needs improvement</span>
            <span className="stat-card__icon"><Icon name="alert" size={18} /></span>
          </div>
          <div className="stat-card__value">{byCategory['Needs Improvement'].length}</div>
          <p className="stat-card__hint">Friction surfaced by the team</p>
        </div>
        <div className="stat-card stat-card--violet">
          <div className="stat-card__top">
            <span className="stat-card__label">Action items</span>
            <span className="stat-card__icon"><Icon name="spark" size={18} /></span>
          </div>
          <div className="stat-card__value">{actionItems.length}</div>
          <p className="stat-card__hint">{converted} converted into backlog stories</p>
        </div>
        <div className="stat-card stat-card--primary">
          <div className="stat-card__top">
            <span className="stat-card__label">Conversion rate</span>
            <span className="stat-card__icon"><Icon name="backlog" size={18} /></span>
          </div>
          <div className="stat-card__value">
            {actionItems.length ? Math.round((converted / actionItems.length) * 100) : 0}%
          </div>
          <p className="stat-card__hint">Intentions becoming planned work</p>
        </div>
      </div>

      <div className="retro-context">
        <div>
          <Badge tone={statusTone(selectedSprint?.status)} dot>{selectedSprint?.status}</Badge>
          <strong>{selectedSprint?.name}</strong>
          <span>
            {selectedSprint && `${formatDate(selectedSprint.start_date)} – ${formatDate(selectedSprint.end_date)}`}
          </span>
        </div>
        <p>
          Action items convert into DoR-ready stories (acceptance criteria and estimate supplied) in the product
          backlog. {canConvert ? 'You can convert as this role.' : 'PO or SM permission is required to convert.'}
        </p>
      </div>

      {retroLoading && !retro && <Spinner label="Loading retro cards…" />}

      <div className="retro-board">
        {CATEGORIES.map((category) => (
          <section key={category.name} className={`retro-column retro-column--${category.tone}`}>
            <header className="retro-column__head">
              <span className={`retro-column__icon retro-column__icon--${category.tone}`}>
                <Icon name={category.icon} size={16} />
              </span>
              <div>
                <h3>{category.name}</h3>
                <p>{category.hint}</p>
              </div>
              <span className="retro-column__count">{byCategory[category.name].length}</span>
            </header>

            <div className="retro-column__body">
              {byCategory[category.name].map((card) => (
                <article key={card.id} className={`retro-card retro-card--${category.tone}`}>
                  <p>{card.content}</p>
                  <div className="retro-card__meta">
                    <Avatar initials={card.avatar_initials} name={card.created_by_name} size="xs" />
                    <span>{card.created_by_name}</span>
                    <span>{formatDateTime(card.created_at)}</span>
                  </div>
                  {category.name === 'Action Item' && (
                    <div className="retro-card__action">
                      {card.converted_to_item_id ? (
                        <Badge tone="success" className="converted-badge">
                          <Icon name="check" size={11} /> Converted to story #{card.converted_to_item_id}
                        </Badge>
                      ) : canConvert ? (
                        <button
                          type="button"
                          className="btn btn--subtle btn--xs"
                          onClick={() => convert(card)}
                          disabled={converting === card.id}
                        >
                          <Icon name="backlog" size={13} />
                          {converting === card.id ? 'Converting…' : 'Convert to backlog story'}
                        </button>
                      ) : (
                        <span className="muted-text small">Not yet converted · PO/SM action</span>
                      )}
                    </div>
                  )}
                </article>
              ))}
              {byCategory[category.name].length === 0 && (
                <EmptyState icon={category.icon} title="No cards yet" message="Add the first honest observation." />
              )}
            </div>

            <div className="retro-add">
              <textarea
                rows={2}
                value={drafts[category.name]}
                onChange={(event) =>
                  setDrafts((current) => ({ ...current, [category.name]: event.target.value }))
                }
                placeholder={category.placeholder}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') addCard(category.name);
                }}
              />
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => addCard(category.name)}
                disabled={!drafts[category.name].trim() || adding === category.name}
              >
                <Icon name="plus" size={14} /> {adding === category.name ? 'Adding…' : 'Add card'}
              </button>
            </div>
          </section>
        ))}
      </div>

      <section className="panel retro-footnote">
        <Icon name="shield" size={18} />
        <div>
          <strong>Why conversion matters</strong>
          <p>
            A retrospective action that never enters the backlog is usually a wish. Conversion creates a story with
            acceptance criteria, Medium priority and a 3-point estimate, so it immediately passes the Definition of
            Ready gate and can be scheduled.
          </p>
        </div>
      </section>
    </div>
  );
}
