import React, { createContext, useContext, useEffect, useState } from "react";
import { io, Socket } from "socket.io-client";
import AccountsRealtimeSync from "./AccountsRealtimeSync";
import AccountsPrefetcher from "./AccountsPrefetcher";
import { getActiveRestoreId } from "../utils/restoreViewContext";

interface SocketContextType {
  socket: Socket | null;
  isConnected: boolean;
}

const SocketContext = createContext<SocketContextType>({
  socket: null,
  isConnected: false,
});

export const useSocket = () => useContext(SocketContext);

interface SocketProviderProps {
  children: React.ReactNode;
}

export const SocketProvider: React.FC<SocketProviderProps> = ({ children }) => {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const isRestoreMode = Boolean(getActiveRestoreId());

  useEffect(() => {
    // Do not connect live mutation sockets while browsing an isolated Restore View
    if (isRestoreMode) {
      setSocket(null);
      setIsConnected(false);
      return;
    }
    // Base URL without the /api path (e.g. http://localhost:5000). A relative VITE_API_URL
    // ("/api", used by server installs) means the backend is same-origin behind nginx, so the
    // page works from any address it is opened at (LAN IP, public IP behind NAT, domain).
    const apiUrl: string | undefined = import.meta.env.VITE_API_URL;
    const baseUrl =
      import.meta.env.VITE_IMAGE_URL ||
      apiUrl?.replace(/\/api\/?$/, "") ||
      (apiUrl ? window.location.origin : "http://localhost:5000");

    // Initialize Socket.io connection.
    // Perf tuning:
    //  - transports: ["websocket"] skips the HTTP polling handshake + upgrade
    //    round-trip. Saves ~100-300ms on connect.
    //  - reconnectionDelay: fast retry on drops for realtime feel
    //  - timeout: fail fast so UI doesn't hang if the server is unreachable
    const socketInstance = io(baseUrl, {
      transports: ["websocket"],
      reconnection: true,
      reconnectionDelay: 300,
      reconnectionDelayMax: 3000,
      reconnectionAttempts: Infinity,
      timeout: 8000,
      extraHeaders: {
        "Bypass-Tunnel-Reminder": "true", // Bypasses localtunnel warning page
        "ngrok-skip-browser-warning": "true", // Bypasses ngrok warning page
      }
    });

    socketInstance.on("connect", () => {
      console.log("🟢 Socket connected:", socketInstance.id);
      setIsConnected(true);
    });

    socketInstance.on("disconnect", (reason) => {
      console.log("🔴 Socket disconnected:", reason);
      setIsConnected(false);
    });

    socketInstance.io.on("reconnect_attempt", (n) => {
      console.log(`🟡 Socket reconnect attempt ${n}`);
      setIsConnected(false);
    });

    socketInstance.io.on("reconnect", (n) => {
      console.log(`🟢 Socket reconnected after ${n} attempts`);
      setIsConnected(true);
    });

    socketInstance.on("connect_error", (err) => {
      console.warn("⚠️ Socket connect error:", err?.message ?? err);
      setIsConnected(false);
    });

    socketInstance.io.on("reconnect_error", (err) => {
      setIsConnected(false);
    });

    socketInstance.io.on("reconnect_failed", () => {
      setIsConnected(false);
    });

    setSocket(socketInstance);

    return () => {
      socketInstance.disconnect();
    };
  }, [isRestoreMode]);

  return (
    <SocketContext.Provider value={{ socket, isConnected }}>
      {!isRestoreMode && <AccountsRealtimeSync />}
      {!isRestoreMode && <AccountsPrefetcher />}
      {children}
    </SocketContext.Provider>
  );
};
