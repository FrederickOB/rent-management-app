/** Runs once when the server starts, before it handles any request. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const [
      { Server, ServerResponse },
      { installSetCookieGuard },
      { installLogRedaction },
      peer,
      { hstsIncludesSubDomains },
    ] = await Promise.all([
      import('node:http'),
      import('./lib/set-cookie-guard'),
      import('./lib/log-redaction'),
      import('./lib/peer-address'),
      import('./lib/security-headers'),
    ]);
    // M11 security review F8: behind the edge, the client's address comes only from the header
    // the edge overwrites; a deployment without it refuses to start.
    if (peer.missingClientIpHeader(process.env)) {
      console.error(
        '[links] CLIENT_IP_HEADER is not set: name the header the edge overwrites with the client address',
      );
      process.exit(1);
    }
    // M12 plan 4.2: HSTS_INCLUDE_SUBDOMAINS is `on` or `off`; anything else stops the server here,
    // rather than failing every request in the proxy.
    try {
      hstsIncludesSubDomains(process.env.HSTS_INCLUDE_SUBDOMAINS);
    } catch {
      console.error('[links] HSTS_INCLUDE_SUBDOMAINS must be "on" or "off"');
      process.exit(1);
    }
    installSetCookieGuard(ServerResponse.prototype);
    // No line this server writes, its own or Next.js's, carries a link token (CLAUDE.md
    // section 9; M8 review LT 1).
    installLogRedaction(console);
    // With no edge in front, the connection's own address (lib/peer-address.ts).
    peer.installPeerAddress(Server.prototype);
  }
}
