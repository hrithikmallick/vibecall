import { MessageCircle, Phone, LogOut } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { clearAuth, getStoredUser } from './services/api';

export default function Dashboard() {
  const navigate = useNavigate();
  const user = getStoredUser();

  const logout = () => {
    clearAuth();
    navigate('/login');
  };

  return (
    <div className="home-container">
      <div className="glass-panel home-card dashboard-card animate-fade-in">
        <div className="home-logo">
          <span>Welcome {user?.displayName || user?.username}</span>
        </div>
        <div className="dashboard-actions">
          <button className="app-choice" onClick={() => navigate('/vibecall')}>
            <Phone size={32} />
            <span>VibeCall</span>
            <small>Start or join video rooms</small>
          </button>
          <button className="app-choice" onClick={() => navigate('/vibechat')}>
            <MessageCircle size={32} />
            <span>VibeChat</span>
            <small>Create assigned chat rooms</small>
          </button>
        </div>
        <button className="btn" style={{ width: '100%', background: 'rgba(255,255,255,0.1)' }} onClick={logout}>
          <LogOut size={18} />
          Logout
        </button>
      </div>
    </div>
  );
}
