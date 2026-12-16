import {
  formatIpAddress,
  isIpNetwork,
  networkContains,
  networkCovers,
  normalizeIpNetwork,
  parseIpAddress,
  parseIpNetwork,
} from './ip-address.util.js';

function contains(network: string, address: string): boolean {
  const parsedNetwork = parseIpNetwork(network);
  const parsedAddress = parseIpAddress(address);
  if (!parsedNetwork || !parsedAddress) {
    throw new Error(`invalid test input: ${network} / ${address}`);
  }
  return networkContains(parsedNetwork, parsedAddress);
}

describe('parseIpAddress', () => {
  it.each(['0.0.0.0', '127.0.0.1', '203.0.113.7', '255.255.255.255', '::', '::1', '2001:db8::1'])(
    'accepts %s',
    (input) => {
      expect(parseIpAddress(input)).not.toBeNull();
    },
  );

  it.each([
    '',
    ' 10.0.0.1',
    '10.0.0.1 ',
    '10.0.0',
    '10.0.0.0.1',
    '256.0.0.1',
    '010.0.0.1', // octal-looking (CWE-1286)
    '10.0.0.01',
    '0x0a.0.0.1',
    '10.0.0.1/32', // a network, not an address
    'localhost',
    'fe80::1%eth0', // zone id
    '1:2:3:4:5:6:7:8:9',
    '2001:db8:::1',
    ':::',
    '::ffff:1.2.3.04',
    'a'.repeat(46),
  ])('rejects %j', (input) => {
    expect(parseIpAddress(input)).toBeNull();
  });

  it('rejects non-string input', () => {
    expect(parseIpAddress(undefined)).toBeNull();
    expect(parseIpAddress(167772161)).toBeNull();
  });

  it('treats IPv4-mapped IPv6 as IPv4', () => {
    expect(parseIpAddress('::ffff:10.1.2.3')).toEqual(parseIpAddress('10.1.2.3'));
    expect(parseIpAddress('::FFFF:a01:203')).toEqual(parseIpAddress('10.1.2.3'));
  });

  it('formats IPv6 canonically (RFC 5952)', () => {
    const format = (input: string) => formatIpAddress(parseIpAddress(input)!);
    expect(format('2001:0DB8:0000:0000:0000:0000:0000:0001')).toBe('2001:db8::1');
    expect(format('2001:db8:0:0:1:0:0:1')).toBe('2001:db8::1:0:0:1');
    expect(format('2001:db8:0:1:1:1:1:1')).toBe('2001:db8:0:1:1:1:1:1');
    expect(format('0:0:0:0:0:0:0:1')).toBe('::1');
    expect(format('::')).toBe('::');
    expect(format('fe80::')).toBe('fe80::');
  });
});

describe('parseIpNetwork / normalizeIpNetwork', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7/32'],
    ['10.0.0.0/8', '10.0.0.0/8'],
    ['192.168.10.0/24', '192.168.10.0/24'],
    ['::1', '::1/128'],
    ['2001:DB8:0::/48', '2001:db8::/48'],
    ['::ffff:10.0.0.1', '10.0.0.1/32'],
    ['::ffff:10.0.0.0/104', '10.0.0.0/8'],
  ])('normalises %s to %s', (input, expected) => {
    expect(normalizeIpNetwork(input)).toBe(expected);
  });

  it.each([
    '0.0.0.0/0', // would allow everyone
    '10.0.0.0/7', // broader than /8
    '::/0',
    '2001:db8::/31', // broader than /32
    '10.0.0.5/8', // host bits set
    '2001:db8::1/64',
    '10.0.0.0/33',
    '::1/129',
    '10.0.0.0/',
    '10.0.0.0/08x',
    '10.0.0.0/-1',
    '10.0.0.0/8/8',
    '::ffff:0:0/80', // mapped prefix shorter than the IPv4 part
    'example.com/24',
  ])('rejects %j', (input) => {
    expect(parseIpNetwork(input)).toBeNull();
    expect(isIpNetwork(input)).toBe(false);
  });
});

describe('networkContains', () => {
  it('matches addresses inside the network only', () => {
    expect(contains('10.20.0.0/16', '10.20.255.1')).toBe(true);
    expect(contains('10.20.0.0/16', '10.21.0.1')).toBe(false);
    expect(contains('203.0.113.7/32', '203.0.113.7')).toBe(true);
    expect(contains('203.0.113.7/32', '203.0.113.8')).toBe(false);
    expect(contains('2001:db8::/32', '2001:db8:ffff::1')).toBe(true);
    expect(contains('2001:db8::/32', '2001:db9::1')).toBe(false);
  });

  it('matches the IPv4-mapped notation of an IPv4 address', () => {
    expect(contains('127.0.0.1', '::ffff:127.0.0.1')).toBe(true);
  });

  it('never matches across IP versions', () => {
    expect(contains('10.0.0.0/8', '::a00:1')).toBe(false);
    expect(contains('::1', '127.0.0.1')).toBe(false);
  });
});

describe('networkCovers', () => {
  const covers = (outer: string, inner: string) =>
    networkCovers(parseIpNetwork(outer)!, parseIpNetwork(inner)!);

  it('is true only when the inner network lies completely inside the outer one', () => {
    expect(covers('10.0.0.0/8', '10.20.0.0/16')).toBe(true);
    expect(covers('10.0.0.0/8', '10.0.0.0/8')).toBe(true);
    expect(covers('10.20.0.0/16', '10.0.0.0/8')).toBe(false);
    expect(covers('10.0.0.0/8', '11.0.0.0/16')).toBe(false);
    expect(covers('127.0.0.1', '127.0.0.1/32')).toBe(true);
    expect(covers('2001:db8::/32', '2001:db8:1::/48')).toBe(true);
    expect(covers('10.0.0.0/8', '2001:db8::/48')).toBe(false);
  });
});
