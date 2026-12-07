import nodemailer from 'nodemailer'

const port=Number(process.env.SMTP_PORT)||587
const transporter=process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
  ? nodemailer.createTransport({
      host:process.env.SMTP_HOST,
      port,
      secure:port===465,
      auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS},
    })
  : undefined

export function emailServiceStatus() {
  return {configured:Boolean(transporter),provider:transporter?'smtp':'not_configured'}
}

export async function sendEmail(message:{to:string;subject:string;text:string}) {
  if (!transporter) throw new Error('SMTP email delivery is not configured')
  const result=await transporter.sendMail({
    from:process.env.EMAIL_FROM||process.env.SMTP_USER,
    ...message,
  })
  if (!result.accepted.length) throw new Error('SMTP provider did not accept the email recipient')
  return {accepted:result.accepted.map(String),messageId:result.messageId}
}
