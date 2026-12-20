import 'next-auth';
import 'next-auth/jwt';

declare module 'next-auth' {
  interface User {
    id: string;
    tenantId: string | null;
    role: import('@/generated/prisma').UserRole;
  }
  interface Session {
    user: {
      id: string;
      tenantId: string | null;
      role: import('@/generated/prisma').UserRole;
    } & import('next-auth').DefaultSession['user'];
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id?: string;
    tenantId?: string | null;
    role?: import('@/generated/prisma').UserRole;
  }
}
