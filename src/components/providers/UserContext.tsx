"use client";

import { createContext, useContext, useState, useCallback } from "react";
import { apiRequest } from "@/lib/api-client";

export interface ClientUser {
  id: string;
  name: string;
  email: string;
  timezone: string;
  currency: string;
  createdAt: string;
}

interface UserContextValue {
  user: ClientUser;
  setUser: (user: ClientUser) => void;
  refreshUser: () => Promise<void>;
}

const UserContext = createContext<UserContextValue | null>(null);

export function UserProvider({
  initialUser,
  children,
}: {
  initialUser: ClientUser;
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<ClientUser>(initialUser);

  const refreshUser = useCallback(async () => {
    const res = await apiRequest<{ user: ClientUser }>("/api/auth/me");
    setUser(res.data.user);
  }, []);

  return (
    <UserContext.Provider value={{ user, setUser, refreshUser }}>
      {children}
    </UserContext.Provider>
  );
}

export function useUser() {
  const ctx = useContext(UserContext);
  if (!ctx) {
    throw new Error("useUser must be used within UserProvider");
  }
  return ctx;
}
