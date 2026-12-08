import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Avatar, Icon } from './ui.jsx';

const ROLE_SHORT = {
  'Product Owner': 'PO',
  'Scrum Master': 'SM',
  Developer: 'DEV',
};

const ROLE_TONE = {
  'Product Owner': 'violet',
  'Scrum Master': 'teal',
  Developer: 'blue',
};

export default function Navbar({ views, activeView, onNavigate }) {
  const { user, switchRole, logout } = useAuth();
  const { notify } = useToast();
  const [switching, setSwitching] = useState(null);

  const handleSwitch = async (role) => {
    if (switching || role === user?.role) return;
    setSwitching(role);
    try {
      const next = await switchRole(role);
      notify(`Demo session switched to ${next.name} (${next.role}).`, 'success');
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setSwitching(null);
    }
  };

  return (
    <header className="topbar">
      <div className="topbar__inner">
        <div className="brand">
          <span className="brand__mark">
            <Icon name="shield" size={21} />
          </span>
          <span className="brand__text">
            <strong>ScrumGuard</strong>
            <small>Agile governance console</small>
          </span>
        </div>

        <nav className="nav-tabs" aria-label="Main navigation">
          {views.map((view) => (
            <button
              key={view.id}
              type="button"
              className={`nav-tab ${activeView === view.id ? 'nav-tab--active' : ''}`}
              onClick={() => onNavigate(view.id)}
            >
              <Icon name={view.icon} size={16} />
              <span>{view.label}</span>
            </button>
          ))}
        </nav>

        <div className="topbar__right">
          <div className="role-switch" aria-label="Demo role switcher">
            <span className="role-switch__label">Demo role</span>
            <div className="role-switch__buttons">
              {Object.keys(ROLE_SHORT).map((role) => (
                <button
                  key={role}
                  type="button"
                  className={`role-btn ${user?.role === role ? 'role-btn--active' : ''}`}
                  onClick={() => handleSwitch(role)}
                  disabled={Boolean(switching)}
                  title={`Switch to ${role}`}
                >
                  {switching === role ? '…' : ROLE_SHORT[role]}
                </button>
              ))}
            </div>
          </div>

          <div className="user-chip">
            <Avatar
              initials={user?.avatar_initials}
              name={user?.name}
              size="sm"
              tone={ROLE_TONE[user?.role] || 'indigo'}
            />
            <span className="user-chip__text">
              <strong>{user?.name}</strong>
              <small>{user?.role}</small>
            </span>
          </div>

          <button type="button" className="icon-btn icon-btn--ghost" onClick={logout} title="Sign out">
            <Icon name="logout" size={18} />
          </button>
        </div>
      </div>
    </header>
  );
}
