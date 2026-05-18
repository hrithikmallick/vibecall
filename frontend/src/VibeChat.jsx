import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MessageCircle, Plus, Users } from 'lucide-react';
import { createChatRoom, listChatRooms, listUsers } from './services/api';

function formatDate(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

export default function VibeChat() {
  const navigate = useNavigate();
  const [rooms, setRooms] = useState([]);
  const [users, setUsers] = useState([]);
  const [name, setName] = useState('');
  const [memberIds, setMemberIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    try {
      const [roomResult, userResult] = await Promise.all([listChatRooms(), listUsers()]);
      setRooms(roomResult.rooms || []);
      setUsers(userResult.users || []);
    } catch (err) {
      setError(err.message || 'Failed to load chat');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
    }, 0);

    return () => clearTimeout(timer);
  }, []);

  const toggleMember = (userId) => {
    setMemberIds((current) =>
      current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId],
    );
  };

  const createRoom = async (event) => {
    event.preventDefault();
    if (!name.trim() || memberIds.length === 0) return;

    setCreating(true);
    setError('');

    try {
      const result = await createChatRoom({
        name: name.trim(),
        memberIds,
      });
      setName('');
      setMemberIds([]);
      await load();
      navigate(`/vibechat/${result.room.id}`);
    } catch (err) {
      setError(err.message || 'Failed to create chat room');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="room-container">
      <div className="glass-panel room-header">
        <div className="room-title">
          <MessageCircle size={24} color="#6366f1" />
          <span>VibeChat</span>
          <span className="badge">{rooms.length} rooms</span>
        </div>
        <button className="btn" style={{ background: 'rgba(255,255,255,0.1)' }} onClick={() => navigate('/dashboard')}>
          Back
        </button>
      </div>

      <div className="chat-home-grid">
        <form className="glass-panel chat-create-panel" onSubmit={createRoom}>
          <div className="sidebar-title">
            <Plus size={20} />
            Create Chat Room
          </div>
          <div className="form-group">
            <label>Chat Room Name</label>
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Sales Team" />
          </div>
          <div className="sidebar-title">
            <Users size={18} />
            Assign Users
          </div>
          <div className="assign-user-list">
            {users.map((user) => (
              <label key={user.id} className="assign-user">
                <input type="checkbox" checked={memberIds.includes(user.id)} onChange={() => toggleMember(user.id)} />
                <span>{user.displayName || user.username}</span>
                <small>{user.username}</small>
              </label>
            ))}
            {!users.length && <div className="empty-chat">Create another user to assign chats.</div>}
          </div>
          {error && <div className="form-error">{error}</div>}
          <button className="btn btn-primary" disabled={creating || !name.trim() || memberIds.length === 0}>
            <Plus size={18} />
            {creating ? 'Creating...' : 'Create Chat'}
          </button>
        </form>

        <div className="glass-panel chat-create-panel">
          <div className="sidebar-title">
            <MessageCircle size={20} />
            Assigned Chats
          </div>
          {loading && <div className="empty-chat">Loading chats...</div>}
          <div className="chat-room-list">
            {rooms.map((room) => (
              <button key={room.id} className="chat-room-item" onClick={() => navigate(`/vibechat/${room.id}`)}>
                <span>{room.name}</span>
                {room.roomCode && <small className="room-code-chip">Code {room.roomCode}</small>}
                <small>
                  {(room.members || [])
                    .map((member) => member.user?.displayName || member.user?.username)
                    .filter(Boolean)
                    .join(', ')}
                </small>
                <small>
                  {room.lastMessage
                    ? `Last message ${formatDate(room.lastMessage.createdAt)}`
                    : `Created ${formatDate(room.createdAt)}`}
                </small>
              </button>
            ))}
            {!loading && rooms.length === 0 && <div className="empty-chat">No assigned chats yet.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
