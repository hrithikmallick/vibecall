import { prisma } from "../prisma.js";

export async function logMeetingEvent({ roomId, companyId, eventType, payload = {} }) {
  if (!roomId || !eventType) return null;

  try {
    let resolvedCompanyId = companyId;

    if (!resolvedCompanyId) {
      const room = await prisma.room.findUnique({
        where: { id: roomId },
        select: { companyId: true },
      });
      resolvedCompanyId = room?.companyId;
    }

    if (!resolvedCompanyId) return null;

    return await prisma.meetingLog.create({
      data: {
        companyId: resolvedCompanyId,
        roomId,
        eventType,
        payload,
      },
    });
  } catch (error) {
    console.error("Failed to write meeting log", error);
    return null;
  }
}
