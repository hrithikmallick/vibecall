import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { Mic, MicOff, Video as VideoIcon, VideoOff, PhoneOff, Users, Copy, MessageCircle, Send } from 'lucide-react';
import { createSocket } from './services/socket';
import { getRoomMessages, getStoredUser } from './services/api';
import { useWebRTC } from './hooks/useWebRTC';

function formatMessageTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

export default function Room() {
  const { roomCode } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const storedUser = getStoredUser();
  const defaultDisplayName = location.state?.name || storedUser?.displayName || storedUser?.username || 'Guest';
  const joinedFromNavigation = Boolean(defaultDisplayName);

  const [userName, setUserName] = useState(defaultDisplayName);
  const [hasJoined, setHasJoined] = useState(joinedFromNavigation);
  const [joinStatus, setJoinStatus] = useState(joinedFromNavigation ? 'joining' : 'idle');
  const [errorReason, setErrorReason] = useState('');
  const [participants, setParticipants] = useState([]);
  const [activeCount, setActiveCount] = useState(0);
  const [socketStatus, setSocketStatus] = useState('Connecting...');
  const [hasRemotePeer, setHasRemotePeer] = useState(false);
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [typingUsers, setTypingUsers] = useState({});

  const socket = useMemo(() => createSocket(), []);
  const typingTimeoutRef = useRef(null);

  const {
    localVideoRef,
    remoteVideoRef,
    connectionState,
    micEnabled,
    cameraEnabled,
    initLocalMedia,
    createOffer,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    toggleMic,
    toggleCamera,
    clearRemoteStream,
    cleanup,
  } = useWebRTC({ socket, roomCode });

  useEffect(() => {
    if (!hasJoined) return undefined;

    let mounted = true;

    function updateParticipants({ activeCount: nextActiveCount = 0, participants: nextParticipants = [] }) {
      if (!mounted) return;
      setActiveCount(nextActiveCount);
      setParticipants(nextParticipants);
      setHasRemotePeer(nextParticipants.some((participant) => participant.socketId !== socket.id));
    }

    function upsertMessage(nextMessage) {
      setMessages((currentMessages) => {
        const existingIndex = currentMessages.findIndex(
          (message) =>
            message.clientMessageId === nextMessage.clientMessageId ||
            (nextMessage.id && message.id === nextMessage.id),
        );

        if (existingIndex === -1) {
          return [...currentMessages, nextMessage];
        }

        const updated = [...currentMessages];
        updated[existingIndex] = {
          ...updated[existingIndex],
          ...nextMessage,
        };
        return updated;
      });
    }

    socket.on('connect', () => {
      setSocketStatus('Connected');
      socket.emit(
        'join-room',
        {
          roomCode,
          displayName: userName.trim() || 'Guest',
        },
        async (response) => {
          if (!mounted) return;

          if (!response?.ok) {
            setJoinStatus('error');
            setErrorReason(response?.reason || 'JOIN_FAILED');
            return;
          }

          setJoinStatus('joined');
          setActiveCount(response.activeCount || 1);
          setParticipants(response.participants || []);
          setHasRemotePeer((response.participants || []).some((participant) => participant.socketId !== socket.id));

          try {
            await initLocalMedia();
            const history = await getRoomMessages({
              roomCode,
              socketId: socket.id,
              limit: 50,
            });
            if (mounted) setMessages(history.messages || []);
          } catch (error) {
            console.error('Failed to get local media', error);
            setJoinStatus('error');
            setErrorReason('MEDIA_PERMISSION_FAILED');
          }
        },
      );
    });

    socket.on('disconnect', () => {
      setSocketStatus('Disconnected');
    });

    socket.on('connect_error', () => {
      setSocketStatus('Unauthorized');
      setJoinStatus('error');
      setErrorReason('AUTH_REQUIRED');
    });

    socket.on('room-error', ({ reason }) => {
      if (!mounted) return;
      setJoinStatus('error');
      setErrorReason(reason || 'JOIN_FAILED');
    });

    socket.on('participant-update', updateParticipants);
    socket.on('participant-list', (nextParticipants) => {
      updateParticipants({
        activeCount: nextParticipants.length,
        participants: nextParticipants,
      });
    });

    socket.on('peer-joined', async () => {
      if (!mounted) return;
      setHasRemotePeer(true);
      try {
        await createOffer();
      } catch (error) {
        console.error('Error creating offer', error);
      }
    });

    socket.on('offer', async ({ offer }) => {
      try {
        setHasRemotePeer(true);
        await handleOffer(offer);
      } catch (error) {
        console.error('Error handling offer', error);
      }
    });

    socket.on('answer', async ({ answer }) => {
      try {
        await handleAnswer(answer);
      } catch (error) {
        console.error('Error handling answer', error);
      }
    });

    socket.on('ice-candidate', async ({ candidate }) => {
      await handleIceCandidate(candidate);
    });

    socket.on('peer-left', () => {
      setHasRemotePeer(false);
      clearRemoteStream();
    });

    socket.on('message:new', (message) => {
      upsertMessage(message);
    });

    socket.on('message:saved', (data) => {
      setMessages((currentMessages) =>
        currentMessages.map((message) =>
          message.clientMessageId === data.clientMessageId
            ? {
                ...message,
                id: data.messageId,
                status: 'saved',
                savedAt: data.savedAt,
              }
            : message,
        ),
      );
    });

    socket.on('message:failed', (data) => {
      setMessages((currentMessages) =>
        currentMessages.map((message) =>
          message.clientMessageId === data.clientMessageId
            ? {
                ...message,
                status: 'failed',
              }
            : message,
        ),
      );
    });

    socket.on('typing:start', ({ socketId, displayName }) => {
      setTypingUsers((currentTypingUsers) => ({
        ...currentTypingUsers,
        [socketId]: displayName || 'Guest',
      }));
    });

    socket.on('typing:stop', ({ socketId }) => {
      setTypingUsers((currentTypingUsers) => {
        const nextTypingUsers = { ...currentTypingUsers };
        delete nextTypingUsers[socketId];
        return nextTypingUsers;
      });
    });

    socket.on('message:read', ({ messageId, socketId: readerSocketId, readAt }) => {
      setMessages((currentMessages) =>
        currentMessages.map((message) =>
          message.id === messageId
            ? {
                ...message,
                reads: [
                  ...(message.reads || []).filter((read) => read.readerSocketId !== readerSocketId),
                  { readerSocketId, readAt },
                ],
              }
            : message,
        ),
      );
    });

    socket.connect();

    return () => {
      mounted = false;
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      socket.emit('leave-room', { roomCode });
      socket.removeAllListeners();
      socket.disconnect();
      cleanup();
    };
  }, [
    clearRemoteStream,
    cleanup,
    createOffer,
    handleAnswer,
    handleIceCandidate,
    handleOffer,
    hasJoined,
    initLocalMedia,
    roomCode,
    socket,
    userName,
  ]);

  const leaveCall = () => {
    navigate('/');
  };

  const startJoin = () => {
    if (!userName.trim()) return;
    setErrorReason('');
    setJoinStatus('joining');
    setHasJoined(true);
  };

  const copyRoomLink = async () => {
    await navigator.clipboard.writeText(window.location.href);
    alert('Room link copied to clipboard!');
  };

  const handleMessageTyping = (event) => {
    setMessageText(event.target.value);

    if (!socket.connected || joinStatus !== 'joined') return;

    socket.emit('typing:start', { roomCode });

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);

    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing:stop', { roomCode });
    }, 1200);
  };

  const sendMessage = (event) => {
    event.preventDefault();

    const body = messageText.trim();
    if (!body || !socket.connected || joinStatus !== 'joined') return;

    const clientMessageId =
      crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    setMessageText('');
    socket.emit('typing:stop', { roomCode });

    socket.emit(
      'message:send',
      {
        roomCode,
        body,
        clientMessageId,
      },
      (response) => {
        if (!response?.success) {
          setMessages((currentMessages) =>
            currentMessages.map((message) =>
              message.clientMessageId === clientMessageId
                ? {
                    ...message,
                    status: 'failed',
                  }
                : message,
            ),
          );
        }
      },
    );
  };

  const markRead = (message) => {
    if (!message.id || message.senderSocketId === socket.id) return;
    socket.emit('message:read', {
      roomCode,
      messageId: message.id,
    });
  };

  const remoteParticipant = participants.find((participant) => participant.socketId !== socket.id);
  const localParticipant = participants.find((participant) => participant.socketId === socket.id);
  const displayParticipants = localParticipant
    ? participants
    : [
        {
          id: 'local-pending',
          socketId: socket.id,
          name: userName || 'You',
        },
        ...participants,
      ].filter((participant, index, list) => list.findIndex((item) => item.socketId === participant.socketId) === index);
  const remoteName = remoteParticipant ? remoteParticipant.name : 'Waiting...';
  const statusText = joinStatus === 'joined' ? `${socketStatus} / ${connectionState}` : socketStatus;
  const typingNames = Object.values(typingUsers);

  if (!hasJoined) {
    return (
      <div className="home-container">
        <div className="glass-panel home-card animate-fade-in">
          <div className="room-title" style={{ justifyContent: 'center', marginBottom: '24px', fontSize: '1.5rem' }}>
            <VideoIcon size={32} color="#6366f1" />
            <span>Join Room</span>
          </div>
          <div className="form-group">
            <label>Your Display Name</label>
            <input
              type="text"
              placeholder="Enter your name"
              value={userName}
              onChange={(event) => setUserName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') startJoin();
              }}
              autoFocus
            />
          </div>
          <button
            className="btn btn-primary"
            style={{ width: '100%' }}
            onClick={startJoin}
            disabled={!userName.trim()}
          >
            Join Call
          </button>
        </div>
      </div>
    );
  }

  if (joinStatus === 'error') {
    const message =
      errorReason === 'ROOM_FULL'
        ? 'This room already has 2 participants.'
        : errorReason === 'AUTH_REQUIRED'
          ? 'Please login again before joining this room.'
        : errorReason === 'MEDIA_PERMISSION_FAILED'
          ? 'Camera or microphone permission was not granted.'
          : errorReason || 'Unable to join this room.';

    return (
      <div className="home-container">
        <div className="glass-panel home-card animate-fade-in">
          <div className="room-title" style={{ justifyContent: 'center', marginBottom: '16px', fontSize: '1.5rem' }}>
            <VideoOff size={32} color="#ef4444" />
            <span>Unable to Join</span>
          </div>
          <p style={{ color: '#cbd5e1', marginBottom: '24px' }}>{message}</p>
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={() => navigate('/')}>
            Go Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="room-container">
      <div className="glass-panel room-header">
        <div className="room-title">
          <VideoIcon size={24} color="#6366f1" />
          <span>VIBE</span>
          <span className="badge">Room: {roomCode}</span>
          <span
            className="badge"
            style={{
              background: socketStatus === 'Connected' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(245, 158, 11, 0.2)',
              color: socketStatus === 'Connected' ? '#34d399' : '#fbbf24',
            }}
          >
            {statusText}
          </span>
          <span className="badge">Participants: {activeCount}/2</span>
        </div>
        <button
          className="btn"
          style={{ background: 'rgba(255,255,255,0.1)', padding: '8px 16px', fontSize: '0.9rem' }}
          onClick={copyRoomLink}
        >
          <Copy size={16} /> Copy Link
        </button>
      </div>

      <div className="room-content">
        <div className="video-grid">
          <div className="video-wrapper">
            <video ref={localVideoRef} autoPlay muted playsInline />
            <div className="video-label">You ({userName})</div>
          </div>

          {hasRemotePeer && (
            <div className="video-wrapper">
              <video ref={remoteVideoRef} autoPlay playsInline />
              <div className="video-label">{remoteName}</div>
            </div>
          )}
        </div>

        <div className="glass-panel sidebar animate-fade-in">
          <div className="sidebar-section">
            <div className="sidebar-title">
              <Users size={20} />
              Participants ({activeCount})
            </div>
            <div className="participant-list">
              {displayParticipants.map((participant) => (
                <div key={participant.id || participant.socketId} className="participant-item">
                  <div className="avatar">{(participant.name || 'G').charAt(0).toUpperCase()}</div>
                  <div style={{ flex: 1, fontWeight: 500 }}>
                    {participant.name || 'Guest'} {participant.socketId === socket.id ? '(You)' : ''}
                  </div>
                  <div className="status-dot" />
                </div>
              ))}
            </div>
          </div>

          <div className="chat-panel">
            <div className="sidebar-title">
              <MessageCircle size={20} />
              Chat
            </div>
            <div className="message-list">
              {messages.length === 0 && <div className="empty-chat">No messages yet</div>}
              {messages.map((message) => {
                const isMine = message.senderSocketId === socket.id;
                return (
                  <button
                    type="button"
                    key={message.clientMessageId || message.id}
                    className={`message-bubble ${isMine ? 'mine' : ''}`}
                    onClick={() => markRead(message)}
                  >
                    <span className="message-author">{isMine ? 'You' : message.senderName || 'Guest'}</span>
                    <span>{message.body}</span>
                    <span className="message-status">
                      {formatMessageTime(message.createdAt || message.savedAt)} - {isMine ? message.status || 'sending' : 'Tap to mark read'}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="typing-line">{typingNames.length ? `${typingNames.join(', ')} typing...` : ''}</div>
            <form className="chat-form" onSubmit={sendMessage}>
              <input
                value={messageText}
                onChange={handleMessageTyping}
                placeholder="Message this room"
                maxLength={5000}
              />
              <button className="btn-icon" type="submit" title="Send message" disabled={!messageText.trim()}>
                <Send size={18} />
              </button>
            </form>
          </div>
        </div>
      </div>

      <div className="glass-panel controls-bar">
        <button className={`btn-icon ${micEnabled ? '' : 'danger'}`} onClick={toggleMic} title="Toggle microphone">
          {micEnabled ? <Mic size={24} /> : <MicOff size={24} />}
        </button>
        <button className={`btn-icon ${cameraEnabled ? '' : 'danger'}`} onClick={toggleCamera} title="Toggle camera">
          {cameraEnabled ? <VideoIcon size={24} /> : <VideoOff size={24} />}
        </button>
        <button className="btn-icon danger" onClick={leaveCall} style={{ width: '64px', height: '64px' }} title="Leave call">
          <PhoneOff size={28} />
        </button>
      </div>
    </div>
  );
}
