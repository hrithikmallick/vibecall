import { prisma } from "../prisma.js";
import { verifyUserToken } from "../utils/token.js";

export async function authMiddleware(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  try {
    const decoded = verifyUserToken(token);
    const user = await prisma.appUser.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        companyId: true,
        username: true,
        displayName: true,
        status: true,
        lastSeenAt: true,
        createdAt: true,
      },
    });

    if (!user) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    req.user = user;
    next();
  } catch {
    return res.status(401).json({ message: "Unauthorized" });
  }
}
