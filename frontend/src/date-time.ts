export function localDateTimeToIso(value:string,timeZone:string) {
  const [date,time]=value.split('T')
  if (!date||!time) throw new Error('Enter a valid event date and time.')
  const [year,month,day]=date.split('-').map(Number)
  const [hour,minute]=time.split(':').map(Number)
  const target=Date.UTC(year,month-1,day,hour,minute)
  const formatter=new Intl.DateTimeFormat('en-US',{
    timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',
  })
  let timestamp=target
  for (let attempt=0;attempt<4;attempt++) {
    const parts=Object.fromEntries(formatter.formatToParts(new Date(timestamp)).map(part=>[part.type,part.value]))
    const represented=Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day),Number(parts.hour),Number(parts.minute),Number(parts.second))
    const adjustment=target-represented
    timestamp+=adjustment
    if (!adjustment) break
  }
  const finalParts=Object.fromEntries(formatter.formatToParts(new Date(timestamp)).map(part=>[part.type,part.value]))
  if (Number(finalParts.year)!==year||Number(finalParts.month)!==month||Number(finalParts.day)!==day||Number(finalParts.hour)!==hour||Number(finalParts.minute)!==minute) {
    throw new Error('That local time does not exist in the selected time zone because of a daylight-saving change.')
  }
  return new Date(timestamp).toISOString()
}

export function isoToLocalDateTime(value:string,timeZone:string) {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{
    timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
  }).formatToParts(new Date(value)).map(part=>[part.type,part.value]))
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}
