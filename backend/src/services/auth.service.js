import bcrypt from "bcryptjs";
import { prisma } from "../prisma.js";
import { signUserToken } from "../utils/token.js";

const PASSWORD_ROUNDS = 10;

function publicUser(user) {
  return {
    id: user.id,
    companyId: user.companyId,
    username: user.username,
    displayName: user.displayName,
    status: user.status,
    lastSeenAt: user.lastSeenAt,
    createdAt: user.createdAt,
  };
}

export async function createUser({ username, password, displayName, companyId }) {
  const normalizedUsername = username.trim().toLowerCase();
  const normalizedCompanyId = String(companyId).trim();
  const passwordHash = await bcrypt.hash(password, PASSWORD_ROUNDS);

  const user = await prisma.appUser.create({
    data: {
      companyId: normalizedCompanyId,
      username: normalizedUsername,
      displayName: displayName?.trim() || normalizedUsername,
      passwordHash,
    },
  });

  const token = signUserToken(user);

  return {
    token,
    user: publicUser(user),
  };
}

export async function loginUser({ username, password, companyId }) {
  const normalizedUsername = username.trim().toLowerCase();
  const normalizedCompanyId = String(companyId).trim();
  const user = await prisma.appUser.findUnique({
    where: {
      companyId_username: {
        companyId: normalizedCompanyId,
        username: normalizedUsername,
      },
    },
  });

  if (!user) {
    return null;
  }

  const valid = await bcrypt.compare(password, user.passwordHash);

  if (!valid) {
    return null;
  }

  await prisma.appUser.update({
    where: { id: user.id },
    data: {
      status: "ONLINE",
      lastSeenAt: new Date(),
    },
  });

  const token = signUserToken(user);

  return {
    token,
    user: publicUser({ ...user, status: "ONLINE", lastSeenAt: new Date() }),
  };
}
