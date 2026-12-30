import { useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import { formValues, Input, Logo, useAction } from '../../components/ui';
import { homeFor, useMe, useSession, type User } from '../../context/session';
import '../../styles/marketing.css';

function Shell({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-art">
        <img className="bg" src="/images/espresso.jpg" alt="" />
        <Logo />
        <div><h2>Every Bill Brings Them Back.</h2><p>Billing and loyalty for your cafe.</p></div>
      </aside>
      <main className="auth-form">
        <div>
          <p><Logo /></p>
          <h1>{title}</h1>
          <p className="muted">{intro}</p>
          {children}
        </div>
      </main>
    </div>
  );
}

function useAuthSubmit(path: string) {
  const session = useSession();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  return useAction((body: Record<string, string>) => api<{ user: User }>(path, { method: 'POST', body }), {
    onSuccess: ({ user }) => {
      session.signedIn(user);
      const home = homeFor(user);
      navigate(from?.startsWith(`/${home.split('/')[1]}/`) ? from : home, { replace: true });
    },
  });
}

export function Login() {
  const login = useAuthSubmit('/auth/login');
  const me = useMe('business');
  if (me.data && !login.isSuccess) return <Navigate to={homeFor(me.data)} replace />;
  return (
    <Shell title="Sign in" intro="For cafe owners and staff. Customers sign in from their cafe's loyalty page.">
      <form className="stack" onSubmit={(e) => login.mutate(formValues(e))}>
        <Input label="Email" name="email" type="email" required autoComplete="username" />
        <Input label="Password" name="password" type="password" required autoComplete="current-password" />
        <button className="btn lg block" disabled={login.isPending}>{login.isPending ? 'Signing in…' : 'Sign in'}</button>
        <div className="row between small"><Link to="/forgot-password">Forgot password?</Link><Link to="/register">Create a cafe account</Link></div>
      </form>
    </Shell>
  );
}

export function Register() {
  const register = useAuthSubmit('/auth/register');
  return (
    <Shell title="Set up your cafe" intro="Start your free trial. No card needed.">
      <form className="form-grid" onSubmit={(e) => register.mutate(formValues(e))}>
        <Input label="Your name" name="name" required maxLength={80} autoComplete="name" />
        <Input label="Cafe name" name="cafeName" required maxLength={80} />
        <Input label="Mobile number" name="phone" type="tel" required autoComplete="tel" placeholder="10 digits" />
        <Input label="City" name="city" required defaultValue="Nagpur" />
        <Input label="Email" name="email" type="email" required autoComplete="email" className="full" />
        <Input label="Password" name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" hint="At least 8 characters" className="full" />
        <div className="full stack">
          <button className="btn lg block" disabled={register.isPending}>{register.isPending ? 'Creating…' : 'Create cafe account'}</button>
          <span className="small">Already registered? <Link to="/login">Sign in</Link></span>
        </div>
      </form>
    </Shell>
  );
}

export function ForgotPassword() {
  const [done, setDone] = useState<{ emailDelivery: boolean }>();
  const send = useAction((body: Record<string, string>) => api<{ emailDelivery: boolean }>('/auth/forgot-password', { method: 'POST', body }), { onSuccess: setDone });
  return (
    <Shell title="Reset your password" intro="We will email you a link that works for 30 minutes.">
      {done ? (
        <p role="status">{done.emailDelivery ? 'If that email has an account, a reset link is on its way.' : 'Email delivery is not set up on this server yet, so no email was sent. Please contact your LoyalBrew administrator.'}</p>
      ) : (
        <form className="stack" onSubmit={(e) => send.mutate(formValues(e))}>
          <Input label="Email" name="email" type="email" required autoComplete="email" />
          <button className="btn lg block" disabled={send.isPending}>Send reset link</button>
        </form>
      )}
      <p className="small" style={{ marginTop: 16 }}><Link to="/login">Back to sign in</Link></p>
    </Shell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const [done, setDone] = useState(false);
  const reset = useAction((body: Record<string, string>) => api('/auth/reset-password', { method: 'POST', body }), { onSuccess: () => setDone(true) });
  return (
    <Shell title="Choose a new password" intro="You will be signed out on all devices.">
      {done ? <p role="status">Password updated. <Link to="/login">Sign in</Link></p> : (
        <form className="stack" onSubmit={(e) => reset.mutate({ ...formValues(e), token: params.get('token') ?? '' })}>
          <Input label="New password" name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" />
          <button className="btn lg block" disabled={reset.isPending}>Update password</button>
        </form>
      )}
    </Shell>
  );
}

export function AcceptInvite() {
  const [params] = useSearchParams();
  const accept = useAuthSubmit('/auth/accept-invite');
  return (
    <Shell title="Accept your invitation" intro="Set a password to activate your account.">
      <form className="stack" onSubmit={(e) => accept.mutate({ ...formValues(e), token: params.get('token') ?? '' })}>
        <Input label="Password" name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" />
        <button className="btn lg block" disabled={accept.isPending}>Activate account</button>
      </form>
    </Shell>
  );
}
