import { useCallback, useRef, useState } from "react";
import { getRtcConfig } from "../services/api";

export function useWebRTC({ socket, roomCode }) {
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const [connectionState, setConnectionState] = useState("new");
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);

  const initLocalMedia = useCallback(async () => {
    if (localStreamRef.current) return localStreamRef.current;

    const stream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true,
    });

    localStreamRef.current = stream;

    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }

    setMicEnabled(stream.getAudioTracks()[0]?.enabled ?? true);
    setCameraEnabled(stream.getVideoTracks()[0]?.enabled ?? true);

    return stream;
  }, []);

  const createPeerConnection = useCallback(async () => {
    if (pcRef.current) return pcRef.current;

    const rtcConfig = await getRtcConfig();
    const pc = new RTCPeerConnection(rtcConfig);
    pcRef.current = pc;

    const localStream = await initLocalMedia();
    localStream.getTracks().forEach((track) => {
      pc.addTrack(track, localStream);
    });

    remoteStreamRef.current = new MediaStream();
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }

    pc.ontrack = (event) => {
      const remoteStream = remoteStreamRef.current;
      event.streams[0]?.getTracks().forEach((track) => {
        if (!remoteStream.getTracks().some((existingTrack) => existingTrack.id === track.id)) {
          remoteStream.addTrack(track);
        }
      });
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && socket?.connected) {
        socket.emit("ice-candidate", {
          roomCode,
          candidate: event.candidate,
        });
      }
    };

    pc.onconnectionstatechange = () => {
      setConnectionState(pc.connectionState);
      socket?.emit("connection-state", {
        roomCode,
        state: pc.connectionState,
      });

      if (pc.connectionState === "failed") {
        try {
          pc.restartIce();
        } catch (error) {
          console.error("ICE restart failed", error);
        }
      }
    };

    return pc;
  }, [initLocalMedia, roomCode, socket]);

  const createOffer = useCallback(async () => {
    const pc = await createPeerConnection();
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    socket.emit("offer", {
      roomCode,
      offer,
    });
  }, [createPeerConnection, roomCode, socket]);

  const handleOffer = useCallback(async (offer) => {
    const pc = await createPeerConnection();
    await pc.setRemoteDescription(new RTCSessionDescription(offer));

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    socket.emit("answer", {
      roomCode,
      answer,
    });
  }, [createPeerConnection, roomCode, socket]);

  const handleAnswer = useCallback(async (answer) => {
    const pc = pcRef.current;
    if (!pc || pc.signalingState === "stable") return;

    await pc.setRemoteDescription(new RTCSessionDescription(answer));
  }, []);

  const handleIceCandidate = useCallback(async (candidate) => {
    const pc = pcRef.current;
    if (!pc || !candidate) return;

    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (error) {
      console.error("Failed to add ICE candidate", error);
    }
  }, []);

  const toggleMic = useCallback(() => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return micEnabled;

    track.enabled = !track.enabled;
    setMicEnabled(track.enabled);

    socket?.emit("media-toggle", {
      roomCode,
      type: "mic",
      enabled: track.enabled,
    });

    return track.enabled;
  }, [micEnabled, roomCode, socket]);

  const toggleCamera = useCallback(() => {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (!track) return cameraEnabled;

    track.enabled = !track.enabled;
    setCameraEnabled(track.enabled);

    socket?.emit("media-toggle", {
      roomCode,
      type: "camera",
      enabled: track.enabled,
    });

    return track.enabled;
  }, [cameraEnabled, roomCode, socket]);

  const clearRemoteStream = useCallback(() => {
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((track) => track.stop());
      remoteStreamRef.current = new MediaStream();
    }

    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }
  }, []);

  const cleanup = useCallback(() => {
    try {
      pcRef.current?.close();
    } catch {
      // Ignore close errors.
    }

    pcRef.current = null;
    setConnectionState("closed");

    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;

    remoteStreamRef.current?.getTracks().forEach((track) => track.stop());
    remoteStreamRef.current = null;
  }, []);

  return {
    localVideoRef,
    remoteVideoRef,
    connectionState,
    micEnabled,
    cameraEnabled,
    initLocalMedia,
    createPeerConnection,
    createOffer,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    toggleMic,
    toggleCamera,
    clearRemoteStream,
    cleanup,
  };
}
