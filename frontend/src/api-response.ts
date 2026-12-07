export async function readApiResponse<T>(response:Response):Promise<T> {
  const text=await response.text()
  if (!text.trim()) {
    throw new Error(response.ok
      ? 'The API returned an empty response.'
      : `API request failed (${response.status}${response.statusText?` ${response.statusText}`:''}).`)
  }

  try {
    return JSON.parse(text) as T
  } catch {
    if (!response.ok) {
      throw new Error(`API request failed (${response.status}${response.statusText?` ${response.statusText}`:''}).`)
    }
    throw new Error('The API returned an invalid JSON response.')
  }
}
