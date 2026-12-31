export interface SkiAvatarPreset {
  id: string
  src: string
  labelKey: string
}

export const SKI_AVATAR_PRESETS: SkiAvatarPreset[] = [
  { id: 'ski-flight', src: '/avatars/ski-flight.svg', labelKey: 'profile.skiAvFlight' },
  { id: 'ski-helmet', src: '/avatars/ski-helmet.svg', labelKey: 'profile.skiAvHelmet' },
  { id: 'ski-yellow-bib', src: '/avatars/ski-yellow-bib.svg', labelKey: 'profile.skiAvBib' },
  { id: 'ski-crossed', src: '/avatars/ski-crossed.svg', labelKey: 'profile.skiAvSkis' },
  { id: 'ski-crystal-globe', src: '/avatars/ski-crystal-globe.svg', labelKey: 'profile.skiAvGlobe' },
  { id: 'ski-hill', src: '/avatars/ski-hill.svg', labelKey: 'profile.skiAvHill' },
]
