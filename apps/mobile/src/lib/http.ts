export async function assertResponseOk(response: Response, fallback: string): Promise<Response> {
  if (response.ok) return response;

  let message: string | undefined;
  try {
    const body = await response.clone().json() as { message?: string | string[] };
    message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
  } catch {
    message = undefined;
  }

  if (message) throw new Error(message);
  throw new Error(`${fallback} (HTTP ${response.status})`);
}
