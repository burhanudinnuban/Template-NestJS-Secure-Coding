import { isIPv6 } from 'node:net';

/**
 * Strict IPv4/IPv6 address and CIDR network handling (no dependencies, no regex backtracking).
 *
 * Used by the IP allow-list. Security rules:
 *  - Only plain addresses are accepted: no hostnames, zone ids (`fe80::1%eth0`), octal or
 *    leading-zero octets (`010.0.0.1` — CWE-1286), or whitespace.
 *  - IPv4-mapped IPv6 (`::ffff:10.0.0.1`) is treated as the IPv4 address, so a rule for
 *    `10.0.0.1` matches both notations (dual-stack servers report the mapped form).
 *  - Networks must have their host bits set to zero: `10.0.0.5/8` is rejected instead of
 *    silently widened to `10.0.0.0/8`.
 *  - Networks broader than /8 (IPv4) or /32 (IPv6) are rejected, so `0.0.0.0/0` can never
 *    switch the allow-list off by accident. Disable the feature explicitly instead.
 */

export type IpVersion = 4 | 6;

export interface IpAddress {
  readonly version: IpVersion;
  /** The address as an unsigned integer. */
  readonly value: bigint;
}

/** A CIDR network. A single address is a /32 (IPv4) or /128 (IPv6) network. */
export interface IpNetwork {
  readonly version: IpVersion;
  /** Network address (host bits are zero). */
  readonly address: bigint;
  readonly prefix: number;
}

const ADDRESS_BITS: Record<IpVersion, number> = { 4: 32, 6: 128 };

/** Broadest network accepted per IP version. */
export const MIN_NETWORK_PREFIX: Record<IpVersion, number> = { 4: 8, 6: 32 };

/** Longest textual form: an IPv6 address with embedded IPv4 (45 chars) + "/128". */
export const MAX_NETWORK_LENGTH = 49;
const MAX_ADDRESS_LENGTH = 45;

/** Decimal octet without leading zeros (no octal/hex forms); the range is checked separately. */
const OCTET_PATTERN = /^(?:0|[1-9]\d{0,2})$/;
const HEXTET_PATTERN = /^[0-9a-f]{1,4}$/;
const PREFIX_PATTERN = /^\d{1,3}$/;

/** Parses a single IP address. Returns null for anything that is not a plain address. */
export function parseIpAddress(input: unknown): IpAddress | null {
  if (typeof input !== 'string' || input.length === 0 || input.length > MAX_ADDRESS_LENGTH) {
    return null;
  }
  if (isIpv4(input)) {
    return { version: 4, value: ipv4ToBigInt(input) };
  }
  if (input.includes('%') || !isIPv6(input)) {
    return null;
  }
  const value = ipv6ToBigInt(input);
  if (value === null) {
    return null;
  }
  // ::ffff:a.b.c.d (IPv4-mapped) -> a.b.c.d
  if (value >> 32n === 0xffffn) {
    return { version: 4, value: value & 0xffffffffn };
  }
  return { version: 6, value };
}

/**
 * Parses an address (`203.0.113.7`) or a network (`10.20.0.0/16`, `2001:db8::/48`).
 * Returns null when invalid, when host bits are set or when the network is too broad.
 */
export function parseIpNetwork(input: unknown): IpNetwork | null {
  if (typeof input !== 'string' || input.length === 0 || input.length > MAX_NETWORK_LENGTH) {
    return null;
  }
  const slash = input.indexOf('/');
  const addressText = slash === -1 ? input : input.slice(0, slash);
  const address = parseIpAddress(addressText);
  if (!address) {
    return null;
  }

  const bits = ADDRESS_BITS[address.version];
  let prefix = bits;
  if (slash !== -1) {
    const prefixText = input.slice(slash + 1);
    if (!PREFIX_PATTERN.test(prefixText)) {
      return null;
    }
    prefix = Number(prefixText);
    // "::ffff:10.0.0.0/104" is the IPv4 network "10.0.0.0/8".
    if (address.version === 4 && addressText.includes(':')) {
      prefix -= 96;
    }
  }
  if (prefix < MIN_NETWORK_PREFIX[address.version] || prefix > bits) {
    return null;
  }
  const hostMask = (1n << BigInt(bits - prefix)) - 1n;
  if ((address.value & hostMask) !== 0n) {
    return null;
  }
  return { version: address.version, address: address.value, prefix };
}

/** True when the value is an address or network accepted by `parseIpNetwork`. */
export function isIpNetwork(value: unknown): value is string {
  return parseIpNetwork(value) !== null;
}

/** True when `address` lies inside `network`. */
export function networkContains(network: IpNetwork, address: IpAddress): boolean {
  if (network.version !== address.version) {
    return false;
  }
  const shift = BigInt(ADDRESS_BITS[network.version] - network.prefix);
  return address.value >> shift === network.address >> shift;
}

/** True when every address of `inner` also lies inside `outer`. */
export function networkCovers(outer: IpNetwork, inner: IpNetwork): boolean {
  return (
    inner.prefix >= outer.prefix &&
    networkContains(outer, { version: inner.version, value: inner.address })
  );
}

/** Canonical text form: `10.20.0.0/16`, `2001:db8::/48`, `203.0.113.7/32`. */
export function formatIpNetwork(network: IpNetwork): string {
  return `${formatIpAddress({ version: network.version, value: network.address })}/${network.prefix}`;
}

/** Canonical text form of an address (RFC 5952 for IPv6). */
export function formatIpAddress(address: IpAddress): string {
  return address.version === 4 ? formatIpv4(address.value) : formatIpv6(address.value);
}

/** Normalises any accepted input (`::ffff:10.0.0.1`, `2001:DB8:0::/48`) to its canonical form. */
export function normalizeIpNetwork(input: unknown): string | null {
  const network = parseIpNetwork(input);
  return network ? formatIpNetwork(network) : null;
}

// ---------- internals ----------

function isIpv4(text: string): boolean {
  const octets = text.split('.');
  return (
    octets.length === 4 &&
    octets.every((octet) => OCTET_PATTERN.test(octet) && Number(octet) <= 255)
  );
}

function ipv4ToBigInt(text: string): bigint {
  return text.split('.').reduce((value, octet) => (value << 8n) | BigInt(octet), 0n);
}

function ipv6ToBigInt(input: string): bigint | null {
  let text = input.toLowerCase();

  // Embedded IPv4 in the last 32 bits: "::ffff:1.2.3.4" -> "::ffff:102:304".
  const lastColon = text.lastIndexOf(':');
  const tail = text.slice(lastColon + 1);
  if (tail.includes('.')) {
    if (!isIpv4(tail)) {
      return null;
    }
    const v4 = ipv4ToBigInt(tail);
    text = `${text.slice(0, lastColon + 1)}${(v4 >> 16n).toString(16)}:${(v4 & 0xffffn).toString(16)}`;
  }

  const halves = text.split('::');
  if (halves.length > 2) {
    return null;
  }
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) {
    return null;
  }
  const groups = [
    ...head,
    ...new Array<string>(halves.length === 2 ? missing : 0).fill('0'),
    ...rest,
  ];

  let value = 0n;
  for (const group of groups) {
    if (!HEXTET_PATTERN.test(group)) {
      return null;
    }
    value = (value << 16n) | BigInt(`0x${group}`);
  }
  return value;
}

function formatIpv4(value: bigint): string {
  return [24n, 16n, 8n, 0n].map((shift) => ((value >> shift) & 0xffn).toString()).join('.');
}

function formatIpv6(value: bigint): string {
  const groups = Array.from({ length: 8 }, (_, index) =>
    Number((value >> BigInt((7 - index) * 16)) & 0xffffn),
  );

  // RFC 5952: compress the longest run (2+ groups) of zeros; the first one on a tie.
  let bestStart = -1;
  let bestLength = 1;
  for (let index = 0; index < groups.length;) {
    if (groups[index] !== 0) {
      index += 1;
      continue;
    }
    let end = index;
    while (end < groups.length && groups[end] === 0) {
      end += 1;
    }
    if (end - index > bestLength) {
      bestStart = index;
      bestLength = end - index;
    }
    index = end;
  }

  const hex = groups.map((group) => group.toString(16));
  if (bestStart === -1) {
    return hex.join(':');
  }
  return `${hex.slice(0, bestStart).join(':')}::${hex.slice(bestStart + bestLength).join(':')}`;
}
