import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Video, LogIn, Plus, ArrowLeft } from 'lucide-react';
import { createRoom, getStoredUser } from './services/api';

export default function Home() {
  const [roomId, setRoomId] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const user = getStoredUser();
  const displayName = user?.displayName || user?.username || 'Guest';

  const handleCreateRoom = async () => {
    setLoading(true);

    try {
      const room = await createRoom();
      navigate(`/room/${room.roomCode}`, { state: { name: displayName } });
    } catch (error) {
      console.error("Failed to create room", error);
      alert("Could not create the room. Please make sure the backend is running.");
    } finally {
      setLoading(false);
    }
  };

  const handleJoinRoom = (e) => {
    e.preventDefault();
    if (!roomId) {
      alert("Please enter Room ID!");
      return;
    }
    navigate(`/room/${roomId.trim().toUpperCase()}`, { state: { name: displayName } });
  };

  return (
    <div className="home-container">
      <div className="glass-panel home-card animate-fade-in">
        <div className="home-logo">
          <Video size={40} color="#6366f1" />
          <span>VibeCall</span>
        </div>
        <button 
          className="btn btn-primary" 
          style={{ width: '100%', marginBottom: '24px' }}
          onClick={handleCreateRoom}
          disabled={loading}
        >
          <Plus size={20} />
          {loading ? 'Creating...' : 'Create New Room'}
        </button>

        <div className="divider">OR JOIN EXISTING</div>

        <form onSubmit={handleJoinRoom}>
          <div className="form-group">
            <label>Room ID</label>
            <input 
              type="text" 
              placeholder="e.g. abc123" 
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
            />
          </div>
          <button 
            type="submit" 
            className="btn" 
            style={{ width: '100%', background: 'rgba(255,255,255,0.1)' }}
          >
            <LogIn size={20} />
            Join Room
          </button>
        </form>

        <button
          className="btn"
          style={{ width: '100%', background: 'rgba(255,255,255,0.1)', marginTop: '16px' }}
          onClick={() => navigate('/dashboard')}
        >
          <ArrowLeft size={18} />
          Back
        </button>
      </div>
    </div>
  );
}
