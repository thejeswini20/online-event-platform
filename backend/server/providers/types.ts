import type { ProviderName, ProviderStatus } from './index.js'

export type ProviderConnector={
  name:ProviderName
  credentialKeys:string[]
  status:()=>ProviderStatus
  sync:()=>Promise<never>
}

export function defineUnimplementedConnector(name:ProviderName,credentialKeys:string[]):ProviderConnector {
  return {
    name,
    credentialKeys,
    status() {
      const credentialsConfigured=credentialKeys.every(key=>Boolean(process.env[key]))
      return {
        name,
        status:credentialsConfigured?'adapter_not_implemented':'not_configured',
        credentialsConfigured,
        connected:false,
        reason:credentialsConfigured
          ?'Credentials exist, but no verified official API adapter is implemented.'
          :'No authorized provider credentials configured.',
      }
    },
    async sync():Promise<never> {
      throw new Error(`${name} connector is not implemented; no provider endpoint was called`)
    },
  }
}
