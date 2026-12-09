import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface StoredUser {
  id: string;
  username: string;
  email: string;
  role: "admin" | "member";
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
  inviteCodeUsed?: string;
}

export interface InviteCode {
  code: string;
  role: "admin" | "member";
  maxUses: number;
  uses: number;
  createdAt: string;
  expiresAt?: string;
}

export interface GatewayStoreData {
  users: StoredUser[];
  invites: InviteCode[];
}

export interface TokenPayload {
  sub: string;
  username: string;
  email: string;
  role: "admin" | "member";
  exp: number;
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, actualSalt, 64).toString("hex");
  return { hash: derived, salt: actualSalt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function signToken(payload: TokenPayload, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token: string, secret: string): TokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${header}.${body}`)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as TokenPayload;
    if (typeof parsed.exp !== "number" || Date.now() >= parsed.exp * 1000) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export class GatewayStore {
  private filePath: string;
  private data: GatewayStoreData;

  constructor(filePath: string, bootstrapInviteCode?: string) {
    this.filePath = filePath;
    if (fs.existsSync(filePath)) {
      this.data = JSON.parse(fs.readFileSync(filePath, "utf8")) as GatewayStoreData;
    } else {
      this.data = { users: [], invites: [] };
      if (bootstrapInviteCode) {
        this.data.invites.push({
          code: bootstrapInviteCode,
          role: "admin",
          maxUses: 1,
          uses: 0,
          createdAt: new Date().toISOString()
        });
      }
      this.save();
    }
  }

  private save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2) + "\n", "utf8");
  }

  registerWithInvite(params: {
    username: string;
    email: string;
    password: string;
    inviteCode: string;
  }): StoredUser {
    const normalizedEmail = params.email.trim().toLowerCase();
    const normalizedUser = params.username.trim();
    if (normalizedUser.length < 3) throw new Error("Username must be at least 3 characters");
    if (!normalizedEmail.includes("@")) throw new Error("Valid email is required");
    if (params.password.length < 8) throw new Error("Password must be at least 8 characters");

    const invite = this.data.invites.find((i) => i.code === params.inviteCode.trim());
    if (!invite) throw new Error("Invalid invite code");
    if (invite.uses >= invite.maxUses) throw new Error("Invite code has already been exhausted");
    if (invite.expiresAt && Date.parse(invite.expiresAt) < Date.now()) {
      throw new Error("Invite code has expired");
    }

    if (
      this.data.users.some(
        (u) =>
          u.email.toLowerCase() === normalizedEmail ||
          u.username.toLowerCase() === normalizedUser.toLowerCase()
      )
    ) {
      throw new Error("Username or email is already registered");
    }

    const { hash, salt } = hashPassword(params.password);
    const user: StoredUser = {
      id: crypto.randomUUID(),
      username: normalizedUser,
      email: normalizedEmail,
      role: invite.role,
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: new Date().toISOString(),
      inviteCodeUsed: invite.code
    };

    invite.uses += 1;
    this.data.users.push(user);
    this.save();
    return user;
  }

  authenticate(identifier: string, password: string): StoredUser | null {
    const idLower = identifier.trim().toLowerCase();
    const user = this.data.users.find(
      (u) => u.email.toLowerCase() === idLower || u.username.toLowerCase() === idLower
    );
    if (!user) return null;
    if (!verifyPassword(password, user.passwordHash, user.passwordSalt)) return null;
    return user;
  }

  createInvite(options: { role?: "admin" | "member"; maxUses?: number; expiresInHours?: number }): InviteCode {
    const code = `DFG-${crypto.randomBytes(4).toString("hex").toUpperCase()}-${crypto
      .randomBytes(4)
      .toString("hex")
      .toUpperCase()}`;
    const invite: InviteCode = {
      code,
      role: options.role ?? "member",
      maxUses: Math.max(1, options.maxUses ?? 1),
      uses: 0,
      createdAt: new Date().toISOString(),
      ...(options.expiresInHours
        ? { expiresAt: new Date(Date.now() + options.expiresInHours * 3600_000).toISOString() }
        : {})
    };
    this.data.invites.push(invite);
    this.save();
    return invite;
  }

  listInvites(): InviteCode[] {
    return [...this.data.invites];
  }
}
