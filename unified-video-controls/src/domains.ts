const HOST_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

// URL・ワイルドカード・ポート付きで貼られても、ホスト名だけを取り出す。
// 「*.example.com」も「example.com」として扱い、サブドメインまで含めて一致させる。
export function normalizeDomain(input: string): string | null {
  let s = input.trim().toLowerCase();
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  s = s.replace(/[/?#].*$/, "");
  s = s.replace(/^\*\./, "").replace(/^\.+/, "");
  s = s.replace(/:\d*$/, "").replace(/\.$/, "");
  if (!s) return null;

  let host: string;
  try {
    host = new URL(`http://${s}`).hostname;
  } catch {
    return null;
  }
  return HOST_RE.test(host) ? host : null;
}

export function normalizeDomainList(inputs: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const v of inputs) {
    if (typeof v !== "string") continue;
    const d = normalizeDomain(v);
    if (d && !out.includes(d)) out.push(d);
  }
  return out;
}

export function toMatchPatterns(domains: readonly string[]): string[] {
  return domains.flatMap((d) =>
    IPV4_RE.test(d) ? [`*://${d}/*`] : [`*://${d}/*`, `*://*.${d}/*`],
  );
}

export function hostMatchesDomain(host: string, domain: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return h === domain || h.endsWith(`.${domain}`);
}

export function matchingDomains(host: string, domains: readonly string[]): string[] {
  return domains.filter((d) => hostMatchesDomain(host, d));
}

export function domainForHost(host: string): string | null {
  return normalizeDomain(host.replace(/^www\./i, ""));
}
