import { intake } from "@/server/scale/notice-registry";

export const runtime = "nodejs";
export function POST(request: Request) {
  return intake("googlecalendar", request);
}
