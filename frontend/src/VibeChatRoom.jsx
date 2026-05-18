import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { MessageCircle, Send, UserPlus, Users, X } from 'lucide-react';
import { createChatSocket } from './services/socket';
import {
  addChatRoomMembersByCode,
  getChatMessages,
  getChatRoom,
  getStoredUser,
  listUsers,
  removeChatRoomMemberByCode,
} from './services/api';

function formatMessageTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

export default function VibeChatRoom() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const user = getStoredUser();
  const socket = useMemo(() => createChatSocket(), []);
  const typingTimeoutRef = useRef(null);
  const [room, setRoom] = useState(null);
  const [messages, setMessages] = useState([]);
  const [users, setUsers] = useState([]);
  const [selectedMemberIds, setSelectedMemberIds] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [status, setStatus] = useState('Connecting...');
  const [typingUsers, setTypingUsers] = useState({});
  const [memberAction, setMemberAction] = useState(false);
  const [error, setError] = useState('');
  const [memberError, setMemberError] = useState('');

  useEffect(() => {
    let mounted = true;

    function upsertMessage(nextMessage) {
      setMessages((currentMessages) => {
        const existingIndex = currentMessages.findIndex(
          (message) =>
            message.clientMessageId === nextMessage.clientMessageId ||
            (nextMessage.id && message.id === nextMessage.id),
        );

        if (existingIndex === -1) return [...currentMessages, nextMessage];

        const updated = [...currentMessages];
        updated[existingIndex] = { ...updated[existingIndex], ...nextMessage };
        return updated;
      });
    }

    async function loadRoom() {
      try {
        const [roomResult, messageResult] = await Promise.all([
          getChatRoom(roomId),
          getChatMessages({ roomId }),
        ]);
        const userResult = await listUsers();

        if (!mounted) return;
        setRoom(roomResult.room);
        setMessages(messageResult.messages || []);
        setUsers(userResult.users || []);
      } catch (err) {
        if (!mounted) return;
        setError(err.message || 'Failed to load chat room');
      }
    }

    socket.on('connect', () => {
      setStatus('Connected');
      socket.emit('chat:join-room', { roomId }, (response) => {
        if (!response?.ok) {
          setError(response?.reason || 'Not allowed');
        }
      });
    });

    socket.on('disconnect', () => setStatus('Disconnected'));
    socket.on('connect_error', () => setStatus('Unauthorized'));
    socket.on('message:new', upsertMessage);
    socket.on('message:saved', (data) => {
      setMessages((currentMessages) =>
        currentMessages.map((message) =>
          message.clientMessageId === data.clientMessageId
            ? { ...message, id: data.messageId, status: 'saved', savedAt: data.savedAt }
            : message,
        ),
      );
    });
    socket.on('message:failed', (data) => {
      setMessages((currentMessages) =>
        currentMessages.map((message) =>
          message.clientMessageId === data.clientMessageId ? { ...message, status: 'failed' } : message,
        ),
      );
    });
    socket.on('typing:start', ({ user: typingUser }) => {
      setTypingUsers((current) => ({ ...current, [typingUser.id]: typingUser.displayName || typingUser.username }));
    });
    socket.on('typing:stop', ({ userId }) => {
      setTypingUsers((current) => {
        const next = { ...current };
        delete next[userId];
        return next;
      });
    });

    loadRoom();
    socket.connect();

    const heartbeat = setInterval(() => {
      if (socket.connected) socket.emit('heartbeat');
    }, 30000);

    return () => {
      mounted = false;
      clearInterval(heartbeat);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [roomId, socket]);

  const handleTyping = (event) => {
    setMessageText(event.target.value);
    if (!socket.connected) return;
    socket.emit('typing:start', { roomId });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => socket.emit('typing:stop', { roomId }), 1200);
  };

  const sendMessage = (event) => {
    event.preventDefault();
    const body = messageText.trim();
    if (!body || !socket.connected) return;

    const clientMessageId = crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setMessageText('');
    socket.emit('typing:stop', { roomId });
    socket.emit('message:send', { roomId, body, clientMessageId });
  };

  const reloadRoom = async () => {
    const [roomResult, userResult] = await Promise.all([getChatRoom(roomId), listUsers()]);
    setRoom(roomResult.room);
    setUsers(userResult.users || []);
  };

  const toggleNewMember = (userId) => {
    setSelectedMemberIds((current) =>
      current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId],
    );
  };

  const addMembers = async () => {
    if (!room?.roomCode || selectedMemberIds.length === 0) return;

    setMemberAction(true);
    setMemberError('');
    try {
      const result = await addChatRoomMembersByCode({ roomCode: room.roomCode, memberIds: selectedMemberIds });
      setRoom(result.room);
      setSelectedMemberIds([]);
      await reloadRoom();
    } catch (err) {
      setMemberError(err.message || 'Failed to add members');
    } finally {
      setMemberAction(false);
    }
  };

  const removeMember = async (memberUserId) => {
    if (!room?.roomCode) return;

    setMemberAction(true);
    setMemberError('');
    try {
      const result = await removeChatRoomMemberByCode({ roomCode: room.roomCode, userId: memberUserId });
      setRoom(result.room);
      await reloadRoom();
    } catch (err) {
      setMemberError(err.message || 'Failed to remove member');
    } finally {
      setMemberAction(false);
    }
  };

  const typingNames = Object.values(typingUsers);
  const activeMembers = room?.members || [];
  const activeMemberIds = new Set(activeMembers.map((member) => member.user?.id).filter(Boolean));
  const availableUsers = users.filter((candidate) => !activeMemberIds.has(candidate.id));
  const currentMembership = activeMembers.find((member) => member.user?.id === user?.id);
  const canManageMembers = currentMembership?.role === 'ADMIN';
  const otherMembers = (room?.members || [])
    .map((member) => member.user)
    .filter((memberUser) => memberUser?.id !== user?.id);
  const chatWith = otherMembers.length
    ? otherMembers.map((memberUser) => memberUser.displayName || memberUser.username).join(', ')
    : room?.name;

  return (
    <div className="room-container">
      <div className="glass-panel room-header">
        <div className="room-title">
          <MessageCircle size={24} color="#6366f1" />
          <span>{room?.name || 'VibeChat'}</span>
          {chatWith && <span className="badge">With: {chatWith}</span>}
          {room?.roomCode && <span className="badge">Code: {room.roomCode}</span>}
          <span className="badge">{status}</span>
        </div>
        <button className="btn" style={{ background: 'rgba(255,255,255,0.1)' }} onClick={() => navigate('/vibechat')}>
          Back
        </button>
      </div>

      <div className="vibechat-room-layout">
        <div className="glass-panel vibechat-main">
          {error && <div className="form-error">{error}</div>}
          <div className="vibechat-message-list">
            {messages.map((message) => {
              const isMine = message.senderId === user?.id;
              const senderName = isMine
                ? 'You'
                : message.sender?.displayName || message.sender?.username || 'Unknown';
              return (
                <div key={message.clientMessageId || message.id} className={`message-bubble ${isMine ? 'mine' : ''}`}>
                  <span className="message-author">{senderName}</span>
                  <span>{message.body}</span>
                  <span className="message-status">
                    {formatMessageTime(message.createdAt || message.savedAt)} - {isMine ? message.status || 'sending' : 'received'}
                  </span>
                </div>
              );
            })}
            {messages.length === 0 && <div className="empty-chat">No messages yet.</div>}
          </div>
          <div className="typing-line">{typingNames.length ? `${typingNames.join(', ')} typing...` : ''}</div>
          <form className="chat-form" onSubmit={sendMessage}>
            <input value={messageText} onChange={handleTyping} placeholder="Type a message" />
            <button className="btn-icon" type="submit" disabled={!messageText.trim()}>
              <Send size={18} />
            </button>
          </form>
        </div>

        <div className="glass-panel sidebar animate-fade-in">
          <div className="sidebar-title">
            <Users size={20} />
            Assigned Users
          </div>
          {memberError && <div className="form-error">{memberError}</div>}
          <div className="participant-list">
            {activeMembers.map((member) => (
              <div key={member.id} className="participant-item">
                <div className="avatar">{(member.user?.displayName || member.user?.username || 'U').charAt(0).toUpperCase()}</div>
                <div style={{ flex: 1, fontWeight: 500 }}>
                  {member.user?.displayName || member.user?.username}
                  <small style={{ display: 'block', color: '#cbd5e1' }}>{member.role.toLowerCase()}</small>
                </div>
                <div className="status-dot" />
                {canManageMembers && member.user?.id !== user?.id && member.user?.id !== room?.createdBy && (
                  <button
                    className="btn-icon btn-icon-small danger"
                    type="button"
                    disabled={memberAction}
                    title="Remove member"
                    onClick={() => removeMember(member.user.id)}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {canManageMembers && (
            <div className="sidebar-section">
              <div className="sidebar-title">
                <UserPlus size={18} />
                Add by Room Code
              </div>
              <div className="room-code-chip">Room code {room?.roomCode}</div>
              <div className="assign-user-list compact">
                {availableUsers.map((candidate) => (
                  <label key={candidate.id} className="assign-user">
                    <input
                      type="checkbox"
                      checked={selectedMemberIds.includes(candidate.id)}
                      onChange={() => toggleNewMember(candidate.id)}
                    />
                    <span>{candidate.displayName || candidate.username}</span>
                    <small>{candidate.username}</small>
                  </label>
                ))}
                {!availableUsers.length && <div className="empty-chat">All company users are already assigned.</div>}
              </div>
              <button className="btn btn-primary" type="button" disabled={memberAction || selectedMemberIds.length === 0} onClick={addMembers}>
                <UserPlus size={18} />
                {memberAction ? 'Saving...' : 'Add Users'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
