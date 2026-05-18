import jwt from "jsonwebtoken";

const JWT_EXPIRES_IN = "7d";

export function signUserToken(user) {
  return jwt.sign(
    {
      userId: user.id,
      username: user.username,
      companyId: user.companyId,
    },
    process.env.JWT_SECRET || "change-me-in-local-dev",
    { expiresIn: JWT_EXPIRES_IN },
  );
}

export function verifyUserToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET || "change-me-in-local-dev");
}
