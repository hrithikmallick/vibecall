import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom';
import Dashboard from './Dashboard';
import Home from './Home';
import Login from './Login';
import ProtectedRoute from './ProtectedRoute';
import Room from './Room';
import VibeChat from './VibeChat';
import VibeChatRoom from './VibeChatRoom';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/login" element={<Login />} />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/vibecall"
          element={
            <ProtectedRoute>
              <Home />
            </ProtectedRoute>
          }
        />
        <Route
          path="/vibechat"
          element={
            <ProtectedRoute>
              <VibeChat />
            </ProtectedRoute>
          }
        />
        <Route
          path="/vibechat/:roomId"
          element={
            <ProtectedRoute>
              <VibeChatRoom />
            </ProtectedRoute>
          }
        />
        <Route
          path="/room/:roomCode"
          element={
            <ProtectedRoute>
              <Room />
            </ProtectedRoute>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
