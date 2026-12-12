import { useState } from 'react';
import { AuthorNotice } from './Rank';
import { DEMO_ACCOUNTS, authenticate } from './auth';
import type { Session } from './auth';

export function Login({ onSignIn, onHome }: { onSignIn(session: Session): void; onHome(): void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const submit = (nextEmail = email, nextPassword = password) => {
    const session = authenticate(nextEmail, nextPassword);
    if (!session) {
      setError('Unknown email or password. Use a demo account below.');
      return;
    }
    setError('');
    onSignIn(session);
  };

  return (
    <div className="login-screen">
      <form
        className="login-card"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <button className="brand brand-btn" type="button" onClick={onHome}><span className="logo" />InfraShape</button>
        <h1>Sign in</h1>
        <p className="login-lead">Local demo. These accounts live in the browser and open the sample workspace.</p>
        <label>
          Email
          <input autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="login-error" role="alert">{error}</p>}
        <button className="btn primary" type="submit">Sign in</button>
        <div className="demo-list">
          {DEMO_ACCOUNTS.map((account) => (
            <button
              key={account.email}
              type="button"
              className="demo-account"
              onClick={() => {
                setEmail(account.email);
                setPassword(account.password);
                submit(account.email, account.password);
              }}
            >
              <b>{account.name}</b>
              <span>{account.email}</span>
              <span>{account.password}</span>
            </button>
          ))}
        </div>
      </form>
      <AuthorNotice />
    </div>
  );
}
