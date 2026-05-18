import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogIn, UserPlus, Video } from 'lucide-react';
import { createUser, loginUser, saveAuth } from './services/api';

export default function Login() {
  const navigate = useNavigate();
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [companyId, setCompanyId] = useState('1');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);

    try {
      const normalizedUsername = username.trim();
      const normalizedDisplayName = displayName.trim();
      const payload = {
        username: normalizedUsername,
        password,
        companyId,
        ...(mode === 'create' ? { displayName: normalizedDisplayName || normalizedUsername } : {}),
      };
      const result = mode === 'create' ? await createUser(payload) : await loginUser(payload);
      saveAuth(result);
      navigate('/dashboard');
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="home-container">
      <form className="glass-panel home-card animate-fade-in" onSubmit={submit}>
        <div className="home-logo">
          <Video size={40} color="#6366f1" />
          <span>Vibe</span>
        </div>
        <div className="auth-toggle">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>
            Login
          </button>
          <button type="button" className={mode === 'create' ? 'active' : ''} onClick={() => setMode('create')}>
            Create User
          </button>
        </div>

        {mode === 'create' && (
          <div className="form-group">
            <label>Display Name</label>
            <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="e.g. Hrithik" />
          </div>
        )}

        <div className="form-group">
          <label>Username</label>
          <input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="username" autoFocus />
        </div>

        <div className="form-group">
          <label>Company</label>
          <select value={companyId} onChange={(event) => setCompanyId(event.target.value)}>
            <option value="1">wazo</option>
            <option value="2">vitwo</option>
            <option value="test">test</option>
          </select>
        </div>

        <div className="form-group">
          <label>Password</label>
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="password" />
        </div>

        {error && <div className="form-error">{error}</div>}

        <button className="btn btn-primary" style={{ width: '100%' }} disabled={loading || !username || !password}>
          {mode === 'create' ? <UserPlus size={20} /> : <LogIn size={20} />}
          {loading ? 'Please wait...' : mode === 'create' ? 'Create User' : 'Login'}
        </button>
      </form>
    </div>
  );
}
