const KNOWN_PROVIDERS = [
  { match: /adsb\.?fi\b/i, url: 'https://adsb.fi/' },
  { match: /adsb\.?lol\b/i, url: 'https://www.adsb.lol/', license: 'ODbL', licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/' },
  { match: /airplanes\.live/i, url: 'https://airplanes.live/api-guide/' },
  { match: /ads-?b ?exchange/i, url: 'https://www.adsbexchange.com/' },
]

// Name and link of whoever collected the positions. The snapshot's own link wins over the known ones.
export function describeProvider(liveStatus) {
  const name = String(liveStatus?.providerLabel ?? '').trim()
  if (!name) return { name: 'Provider not supplied', url: null, license: null, licenseUrl: null }
  const known = KNOWN_PROVIDERS.find((provider) => provider.match.test(name))
  return {
    name,
    url: liveStatus.providerUrl ?? known?.url ?? null,
    license: liveStatus.providerLicense ?? known?.license ?? null,
    licenseUrl: liveStatus.providerLicenseUrl ?? known?.licenseUrl ?? null,
  }
}
