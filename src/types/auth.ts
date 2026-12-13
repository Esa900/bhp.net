export interface AuthUser {
  id: string;
  username: string;
  email: string;
  fullName?: string;
  role?: 'admin' | 'user' | 'employee';
  createdAt: string;
  lastLoginAt?: string;
  hasPassword?: boolean;
}

export interface AuthSession {
  user: AuthUser;
  token: string;
  expiresAt: number;
}
