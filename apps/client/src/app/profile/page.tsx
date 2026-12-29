"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from "react";
import { Camera, KeyRound, Monitor, ShieldCheck, UserRound } from "lucide-react";
import { LoadingButton, PanelSkeleton } from "@/components/loading-system";
import { useAuthSession } from "@/components/auth-boundary";
import { useSystemSettings, type ProfilePreferences } from "@/components/system-settings-provider";
import { apiFetch } from "@/lib/api";

type ProfileData = {
  id: string;
  name: string;
  username: string | null;
  email: string;
  role: string;
  createdAt: string;
  lastLoginAt: string | null;
  profile: ProfilePreferences & {
    phone: string;
    employeeId: string;
    department: string;
    designation: string;
    address: string;
    city: string;
    state: string;
    country: string;
    postalCode: string;
    bio: string;
    avatar: string;
    language: "en";
    notifications: { email: boolean; inApp: boolean };
  };
};
type Session = { id: string; createdAt: string; expiresAt: string; current: boolean };

const textInput = "mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800";
const passwordStrength = (value: string) => [
  value.length >= 12,
  /[a-z]/.test(value),
  /[A-Z]/.test(value),
  /\d/.test(value),
  /[^A-Za-z0-9]/.test(value),
].filter(Boolean).length;

export default function ProfilePage() {
  const { user, setUser } = useAuthSession();
  const { applyProfile, formatDateTime } = useSystemSettings();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [editing, setEditing] = useState(false);
  const [savedProfile, setSavedProfile] = useState<ProfileData | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);

  useEffect(() => () => { if (avatarPreview?.startsWith("blob:")) URL.revokeObjectURL(avatarPreview); }, [avatarPreview]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [profileResponse, sessionsResponse] = await Promise.all([
        apiFetch("/profile"),
        apiFetch("/profile/sessions"),
      ]);
      const [profileBody, sessionsBody] = await Promise.all([profileResponse.json(), sessionsResponse.json()]);
      if (!profileResponse.ok || !sessionsResponse.ok) {
        const body = !profileResponse.ok ? profileBody : sessionsBody;
        throw new Error(body && typeof body.message === "string" ? body.message : "Could not load profile.");
      }
      setProfile(profileBody as ProfileData);
      setSessions(sessionsBody as Session[]);
      setSavedProfile(profileBody as ProfileData);
      setEditing(false);
      applyProfile(profileBody.profile);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load profile.");
    } finally {
      setLoading(false);
    }
  }, [applyProfile]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  function update<K extends keyof ProfileData>(key: K, value: ProfileData[K]) {
    setProfile((current) => current ? { ...current, [key]: value } : current);
    setError("");
    setSuccess("");
  }

  function updatePreference<K extends keyof ProfileData["profile"]>(
    key: K,
    value: ProfileData["profile"][K],
  ) {
    setProfile((current) => current
      ? { ...current, profile: { ...current.profile, [key]: value } }
      : current);
    setError("");
    setSuccess("");
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || saving) return;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const response = await apiFetch("/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: profile.name,
          username: profile.username,
          email: profile.email,
          phone: profile.profile.phone,
          employeeId: profile.profile.employeeId,
          department: profile.profile.department,
          designation: profile.profile.designation,
          address: profile.profile.address,
          city: profile.profile.city,
          state: profile.profile.state,
          country: profile.profile.country,
          postalCode: profile.profile.postalCode,
          bio: profile.profile.bio,
          avatar: profile.profile.avatar,
          language: profile.profile.language,
          timezone: profile.profile.timezone,
          dateFormat: profile.profile.dateFormat,
          timeFormat: profile.profile.timeFormat,
          notifications: profile.profile.notifications,
          theme: profile.profile.theme,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "Profile update failed.");
      setProfile(body as ProfileData);
      setSavedProfile(body as ProfileData);
      setEditing(false);
      setUser((current) => current ? { ...current, name: body.name, email: body.email, avatar: body.profile?.avatar ?? "" } : current);
      if (avatarPreview?.startsWith("blob:")) URL.revokeObjectURL(avatarPreview);
      setAvatarPreview(null);
      applyProfile(body.profile);
      setSuccess("Profile and personal preferences saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Profile update failed.");
    } finally {
      setSaving(false);
    }
  }

  async function uploadAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !profile) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 1024 * 1024) {
      setError("Choose a PNG, JPEG, or WebP image no larger than 1 MB.");
      event.target.value = "";
      return;
    }
    setError("");
    setSuccess("");
    if (avatarPreview?.startsWith("blob:")) URL.revokeObjectURL(avatarPreview);
    setAvatarPreview(URL.createObjectURL(file));
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") updatePreference("avatar", reader.result);
      else setError("Could not read the selected image.");
    };
    reader.onerror = () => setError("Could not read the selected image.");
    reader.readAsDataURL(file);
  }

  async function saveTheme(theme: ProfilePreferences["theme"]) {
    if (!profile) return;
    updatePreference("theme", theme);
    try {
      const response = await apiFetch("/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "Could not save theme.");
      setProfile(body as ProfileData);
      applyProfile(body.profile);
      setSuccess("Theme preference saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save theme.");
      await load();
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwordSaving) return;
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    if (newPassword.length < 12 || passwordStrength(newPassword) < 4) {
      setError("Use at least 12 characters with four of: lowercase, uppercase, number, and symbol.");
      return;
    }
    setPasswordSaving(true);
    setError("");
    setSuccess("");
    try {
      const response = await apiFetch("/profile/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "Password change failed.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccess("Password changed. Other active sessions were signed out.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Password change failed.");
    } finally {
      setPasswordSaving(false);
    }
  }

  async function revokeSession(session: Session) {
    if (session.current || !window.confirm("Sign out this session?")) return;
    try {
      const response = await apiFetch(`/profile/sessions/${session.id}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "Could not revoke session.");
      await load();
      setSuccess("Session revoked.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke session.");
    }
  }

  return <main className="min-h-screen bg-slate-50 px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:px-8">
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800"><UserRound /></span>
        <div><p className="text-sm font-semibold text-emerald-800">Account</p><h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">My profile</h1><p className="mt-1 text-sm text-slate-600">Manage your personal information, security, and preferences.</p></div>
      </header>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
      {success && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{success}</p>}
      {loading || !profile ? <PanelSkeleton className="h-[560px]" /> : <>
        <form onSubmit={saveProfile} className="space-y-5">
          <fieldset disabled={!editing || saving} className="space-y-5">
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
            <h2 className="font-semibold text-slate-900">Personal information</h2>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-slate-100 text-emerald-800">
                {(avatarPreview || profile.profile.avatar) ? <img src={avatarPreview || profile.profile.avatar} alt="Profile" className="h-full w-full object-cover" /> : <span className="text-2xl font-semibold">{profile.name.slice(0, 1).toUpperCase()}</span>}
              </div>
              <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium"><Camera size={16} />Upload picture<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => void uploadAvatar(event)} /></label>
              {profile.profile.avatar && <button type="button" onClick={() => updatePreference("avatar", "")} className="min-h-10 rounded-lg border border-red-200 px-3 text-sm font-medium text-red-700">Remove picture</button>}
              <span className="text-xs text-slate-500">PNG, JPEG or WebP · up to 1 MB</span>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">Full name<input required maxLength={100} value={profile.name} onChange={(event) => update("name", event.target.value)} className={textInput} /></label>
              <label className="text-sm font-medium text-slate-700">Username<input required minLength={3} maxLength={32} value={profile.username ?? ""} onChange={(event) => update("username", event.target.value)} className={textInput} /></label>
              <label className="text-sm font-medium text-slate-700">Email<input required type="email" maxLength={254} value={profile.email} onChange={(event) => update("email", event.target.value)} className={textInput} /></label>
              <label className="text-sm font-medium text-slate-700">Phone<input maxLength={30} value={profile.profile.phone} onChange={(event) => updatePreference("phone", event.target.value)} className={textInput} /></label>
              <label className="text-sm font-medium text-slate-700">Employee ID<input maxLength={50} value={profile.profile.employeeId} onChange={(event) => updatePreference("employeeId", event.target.value)} className={textInput} /></label>
              <label className="text-sm font-medium text-slate-700">Department<input maxLength={80} value={profile.profile.department} onChange={(event) => updatePreference("department", event.target.value)} className={textInput} /></label>
              <label className="text-sm font-medium text-slate-700">Designation<input maxLength={80} value={profile.profile.designation} onChange={(event) => updatePreference("designation", event.target.value)} className={textInput} /></label>
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">Address<input maxLength={200} autoComplete="street-address" value={profile.profile.address} onChange={(event) => updatePreference("address", event.target.value)} className={textInput} /></label>
              <label className="text-sm font-medium text-slate-700">City<input maxLength={80} autoComplete="address-level2" value={profile.profile.city} onChange={(event) => updatePreference("city", event.target.value)} className={textInput} /></label>
              <label className="text-sm font-medium text-slate-700">State<input maxLength={80} autoComplete="address-level1" value={profile.profile.state} onChange={(event) => updatePreference("state", event.target.value)} className={textInput} /></label>
              <label className="text-sm font-medium text-slate-700">Country<input maxLength={80} autoComplete="country-name" value={profile.profile.country} onChange={(event) => updatePreference("country", event.target.value)} className={textInput} /></label>
              <label className="text-sm font-medium text-slate-700">Postal code<input maxLength={20} autoComplete="postal-code" value={profile.profile.postalCode} onChange={(event) => updatePreference("postalCode", event.target.value)} className={textInput} /></label>
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">Bio<textarea maxLength={500} rows={4} value={profile.profile.bio} onChange={(event) => updatePreference("bio", event.target.value)} className={`${textInput} resize-y`} aria-describedby="profile-bio-limit" /><span id="profile-bio-limit" className="mt-1 block text-xs font-normal text-slate-500">Up to 500 characters</span></label>
              <label className="text-sm font-medium text-slate-700">Role<input disabled value={profile.role} className={`${textInput} bg-slate-100`} /></label>
            </div>
            <div className="mt-4 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
              <p>Account created: {formatDateTime(profile.createdAt)}</p>
              <p>Last login: {profile.lastLoginAt ? formatDateTime(profile.lastLoginAt) : "No recorded login"}</p>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
            <h2 className="flex items-center gap-2 font-semibold text-slate-900"><Monitor size={18} />Personal preferences</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">Theme
                <select value={profile.profile.theme} onChange={(event) => void saveTheme(event.target.value as ProfilePreferences["theme"])} className={textInput}>
                  <option value="light">Light</option><option value="dark">Dark</option><option value="system">System Default</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">Language
                <select value={profile.profile.language} onChange={(event) => updatePreference("language", event.target.value as "en")} className={textInput}><option value="en">English</option></select>
              </label>
              <label className="text-sm font-medium text-slate-700">Time zone<input list="profile-timezones" value={profile.profile.timezone} onChange={(event) => updatePreference("timezone", event.target.value)} className={textInput} /><datalist id="profile-timezones">{["Asia/Kolkata","UTC","America/New_York","America/Los_Angeles","Europe/London","Europe/Berlin","Asia/Dubai","Asia/Singapore"].map((zone) => <option key={zone} value={zone} />)}</datalist></label>
              <label className="text-sm font-medium text-slate-700">Date format
                <select value={profile.profile.dateFormat} onChange={(event) => updatePreference("dateFormat", event.target.value as ProfilePreferences["dateFormat"])} className={textInput}><option>DD MMM YYYY</option><option>MM/DD/YYYY</option><option>YYYY-MM-DD</option></select>
              </label>
              <label className="text-sm font-medium text-slate-700">Time format
                <select value={profile.profile.timeFormat} onChange={(event) => updatePreference("timeFormat", event.target.value as ProfilePreferences["timeFormat"])} className={textInput}><option value="24h">24-hour</option><option value="12h">12-hour</option></select>
              </label>
              <fieldset className="flex flex-wrap gap-4 rounded-lg border p-3 text-sm text-slate-700 sm:col-span-2">
                <legend className="px-1">Notifications</legend>
                <label className="flex items-center gap-2"><input type="checkbox" checked={profile.profile.notifications.email} onChange={(event) => updatePreference("notifications", { ...profile.profile.notifications, email: event.target.checked })} />Email notifications</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={profile.profile.notifications.inApp} onChange={(event) => updatePreference("notifications", { ...profile.profile.notifications, inApp: event.target.checked })} />In-app notifications</label>
              </fieldset>
            </div>
            <p className="mt-3 text-xs text-slate-500">Theme updates immediately. Save the form to persist other profile preferences. Notification delivery is not currently configured.</p>
          </section>
          </fieldset>
          <div className="flex flex-wrap justify-end gap-3">
            {!editing && <button type="button" onClick={() => { setSavedProfile(profile ? structuredClone(profile) : null); setEditing(true); }} className="min-h-11 rounded-lg bg-emerald-800 px-5 text-sm font-semibold text-white hover:bg-emerald-900">Edit Profile</button>}
            {editing && <button type="button" onClick={() => { if (savedProfile) setProfile(structuredClone(savedProfile)); if (avatarPreview?.startsWith("blob:")) URL.revokeObjectURL(avatarPreview); setAvatarPreview(null); setEditing(false); setError(""); setSuccess(""); }} className="min-h-11 rounded-lg border border-slate-300 px-5 text-sm font-semibold text-slate-700">Cancel</button>}
            {editing && <LoadingButton type="submit" pending={saving} pendingLabel="Saving profile…" className="min-h-11 rounded-lg bg-emerald-800 px-5 font-semibold text-white">Save Profile</LoadingButton>}
          </div>
        </form>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <h2 className="flex items-center gap-2 font-semibold text-slate-900"><KeyRound size={18} />Change password</h2>
          <form onSubmit={changePassword} className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">Current password<input type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className={textInput} /></label>
            <span className="hidden sm:block" />
            <label className="text-sm font-medium text-slate-700">New password<input type="password" autoComplete="new-password" required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className={textInput} /><span className="mt-1 block text-xs text-slate-500">At least 12 characters and four character classes · strength {passwordStrength(newPassword)}/5</span></label>
            <label className="text-sm font-medium text-slate-700">Confirm new password<input type="password" autoComplete="new-password" required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className={textInput} /></label>
            <div className="sm:col-span-2"><LoadingButton pending={passwordSaving} pendingLabel="Updating password…" className="min-h-11 rounded-lg border px-4 font-semibold text-slate-700">Change password</LoadingButton></div>
          </form>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <h2 className="flex items-center gap-2 font-semibold text-slate-900"><ShieldCheck size={18} />Active sessions</h2>
          <ul className="mt-3 divide-y">{sessions.map((session) => <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <span>{session.current ? "This session" : "Signed-in session"} · started {formatDateTime(session.createdAt)} · expires {formatDateTime(session.expiresAt)}</span>
            {!session.current && <button type="button" onClick={() => void revokeSession(session)} className="min-h-9 rounded-lg border px-3 text-xs font-semibold">Revoke</button>}
          </li>)}</ul>
          {!sessions.length && <p className="mt-3 text-sm text-slate-500">No active sessions found.</p>}
          <p className="mt-2 text-xs text-slate-500">Current session ID: {user?.id ? "hidden" : "unavailable"}.</p>
        </section>
      </>}
    </div>
  </main>;
}
