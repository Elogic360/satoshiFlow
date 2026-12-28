import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatApiError } from '../api/client.js';
import { SatomotoFlowLogo } from '../pages/landing/SatomotoFlowLogo.js';
import { useAuth } from './AuthContext.js';

export function RegisterPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [merchantName, setMerchantName] = useState('');
  const [merchantSlug, setMerchantSlug] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await auth.register({ merchantName, merchantSlug, email, password });
      navigate('/dashboard');
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card card stack">
        <RegisterHeading />
        <form className="stack" onSubmit={(e) => void onSubmit(e)}>
          <Field label="Merchant name" id="merchantName">
            <input
              id="merchantName"
              required
              minLength={2}
              value={merchantName}
              onChange={(e) => setMerchantName(e.target.value)}
            />
          </Field>
          <Field label="Merchant slug" id="merchantSlug">
            <input
              id="merchantSlug"
              required
              pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
              value={merchantSlug}
              onChange={(e) => setMerchantSlug(e.target.value)}
            />
          </Field>
          <Field label="Email" id="email">
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Password (min 12 chars)" id="password">
            <input
              id="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {error && <div className="alert alert-error">{error}</div>}
          <button className="btn btn-primary" type="submit" disabled={submitting}>
            {submitting ? 'Creating…' : 'Create merchant'}
          </button>
        </form>
        <p className="muted">
          Already registered? <Link to="/login">Sign in</Link>
          {' · '}
          <Link to="/">Back to home</Link>
        </p>
      </div>
    </div>
  );
}

function RegisterHeading() {
  return (
    <>
      <div className="brand">
        <SatomotoFlowLogo variant="conduit" size={36} theme="dark" showWordmark={false} />
        <div>
          <p className="brand-subtitle">Merchant Portal</p>
        </div>
      </div>
      <h2>Register merchant</h2>
    </>
  );
}

function Field(props: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="form-field">
      <label htmlFor={props.id}>{props.label}</label>
      {props.children}
    </div>
  );
}