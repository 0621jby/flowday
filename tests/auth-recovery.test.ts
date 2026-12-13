import { afterEach, beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  getUser: vi.fn(),
  updateUser: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => ({ auth }),
}));
vi.mock("@/lib/supabase/config", () => ({ cloudConfig: () => ({}) }));
import { POST } from "../src/app/api/auth/[action]/route";
import { GET } from "../src/app/auth/callback/route";

const origin = "https://flowday.example";
const email = "member@example.com";
function post(action: string, body: object) {
  return POST(
    new Request(`${origin}/api/auth/${action}`, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ action }) },
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
});
afterEach(() => vi.unstubAllEnvs());

it("accepts six characters for signup and rejects five", async () => {
  auth.signUp.mockResolvedValue({ data: { session: null } });
  expect((await post("signup", { email, password: "12345" })).status).toBe(400);
  expect((await post("signup", { email, password: "123456" })).status).toBe(
    200,
  );
  expect(auth.signUp).toHaveBeenCalledOnce();
});

it("uses the existing callback for recovery and requires an authenticated user to change the password", async () => {
  auth.resetPasswordForEmail.mockResolvedValue({});
  expect((await post("forgot", { email })).status).toBe(200);
  expect(auth.resetPasswordForEmail).toHaveBeenCalledWith(email, {
    redirectTo: `${origin}/auth/callback`,
  });
  auth.exchangeCodeForSession.mockResolvedValue({
    data: { redirectType: "recovery" },
  });
  expect(
    (
      await GET(new Request(`${origin}/auth/callback?code=example`))
    ).headers.get("location"),
  ).toBe(`${origin}/auth?reset=1`);
  auth.getUser.mockResolvedValueOnce({ data: { user: null } });
  expect((await post("reset", { password: "123456" })).status).toBe(401);
  expect(auth.updateUser).not.toHaveBeenCalled();
  auth.getUser.mockResolvedValueOnce({ data: { user: { id: "user" } } });
  auth.updateUser.mockResolvedValue({});
  expect((await post("reset", { password: "123456" })).status).toBe(200);
  expect(auth.updateUser).toHaveBeenCalledWith({ password: "123456" });
});
