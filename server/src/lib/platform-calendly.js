import prisma from "./prisma.js";

export async function platformCalendlyPointer() {
  return (await prisma.platformSetting.findUnique({ where: { key: "platform.calendly" } }))?.value || null;
}
