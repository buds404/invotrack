import { createContext, useContext } from "react";

import type { User } from "./types";

export interface Auth {
  user: User;
  version: string;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth outside AuthContext");
  return auth;
}
