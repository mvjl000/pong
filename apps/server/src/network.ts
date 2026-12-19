import { networkInterfaces } from 'node:os';

const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
/** VPNs, containers and virtual machines: a phone on the Wi-Fi cannot reach these. */
const VIRTUAL = /^(utun|tun|tap|bridge|docker|br-|veth|vmnet|vEthernet|llw|awdl)/i;

/** This machine's addresses on the local network, most likely candidate first. */
export function localAddresses(): string[] {
  return Object.entries(networkInterfaces())
    .filter(([name]) => !VIRTUAL.test(name))
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
    .flatMap(([, addresses]) => addresses ?? [])
    .filter((a) => a.family === 'IPv4' && !a.internal && PRIVATE.test(a.address))
    .map((a) => a.address);
}
