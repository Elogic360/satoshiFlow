import { useEffect, useState } from 'react';
import type { ApiKeyPublic } from '../api/types.js';
import { useAuth } from '../auth/AuthContext.js';
import { apiKeyBusinessLabel } from '../lib/apiKeyLabel.js';

export function BusinessSwitcher(props: {
  value: string;
  onChange: (apiKeyId: string) => void;
}) {
  const { client } = useAuth();
  const [keys, setKeys] = useState<ApiKeyPublic[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await client.listApiKeys();
        if (!cancelled) {
          setKeys(result.data.filter((key) => key.revokedAt === null));
        }
      } catch {
        if (!cancelled) {
          setKeys([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client]);

  return (
    <div className="filters">
      <label>
        Business
        <select
          aria-label="Business / API key"
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
        >
          <option value="">All Businesses</option>
          {keys.map((key) => (
            <option key={key.id} value={key.id}>
              {apiKeyBusinessLabel(key)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
