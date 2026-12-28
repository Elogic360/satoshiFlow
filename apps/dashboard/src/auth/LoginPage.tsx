import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { formatApiError } from '../api/client.js';
import { SatomotoFlowLogo } from '../pages/landing/SatomotoFlowLogo.js';
import { useAuth } from './AuthContext.js';

export function LoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await auth.login({ email, password });
      const returnTo = searchParams.get('returnTo');
      navigate(returnTo && returnTo.startsWith('/dashboard') ? returnTo : '/dashboard');
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card card stack">
        <div className="brand">
          <SatomotoFlowLogo variant="conduit" size={36} theme="dark" showWordmark={false} />
          <div>
            <p className="brand-subtitle">Merchant Portal</p>
          </div>
        </div>
        <h2>Sign in</h2>
        <form className="stack" onSubmit={(e) => void onSubmit(e)}>
          <AuthField label="Email" id="email">
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </AuthField>
          <AuthField label="Password" id="password">
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </AuthField>
          {error && <div className="alert alert-error">{error}</div>}
          <button className="btn btn-primary" type="submit" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="muted">
          Need an account? <Link to="/register">Register merchant</Link>
          {' · '}
          <Link to="/">Back to home</Link>
        </p>
      </div>
    </div>
  );
}

function AuthField(props: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="form-field">
      <label htmlFor={props.id}>{props.label}</label>
      {props.children}
    </div>
  );
}