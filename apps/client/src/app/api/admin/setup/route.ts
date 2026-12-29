import { NextResponse } from "next/server";
import { apiUrl } from "@/lib/api";

export async function POST(request: Request) {
  const token = process.env.ADMIN_BOOTSTRAP_TOKEN;
  if (!token || token.length < 32) {
    return NextResponse.json({ message: "Administrator setup is not configured on the web server." }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Administrator setup request must contain valid JSON." }, { status: 400 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(apiUrl("/auth/bootstrap"), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-bootstrap-token": token },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json({ message: "The SmartWMS backend could not be reached. Please try again later." }, { status: 502 });
  }

  const text = await upstream.text();
  return new NextResponse(text, {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("content-type") || "application/json" },
  });
}
