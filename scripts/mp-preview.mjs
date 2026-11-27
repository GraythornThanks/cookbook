import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import ci from 'miniprogram-ci'
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const appid = process.env.VITE_MP_APPID || ''
const privateKeyPath = resolve(
  process.cwd(),
  process.env.MP_PRIVATE_KEY_PATH || `.secrets/private.${appid}.key`,
)
const projectPath = resolve(process.cwd(), 'dist/build/mp-weixin')

if (!appid || appid === 'wx0000000000000000' || !existsSync(privateKeyPath)) {
  console.error(
    `[mp:preview] 请先在 .env.local 中填写 VITE_MP_APPID，并将上传私钥放入 .secrets/private.<appid>.key`,
  )
  process.exit(1)
}

if (!existsSync(projectPath)) {
  console.error('[mp:preview] 未找到小程序构建产物，请先执行 pnpm build:mp-weixin')
  process.exit(1)
}

const project = new ci.Project({
  appid,
  type: 'miniProgram',
  projectPath,
  privateKeyPath,
  ignores: ['node_modules/**/*'],
})

const qrOutIdx = process.argv.indexOf('--qr-out')
const qrOutPath = qrOutIdx >= 0 && process.argv[qrOutIdx + 1]
  ? resolve(process.cwd(), process.argv[qrOutIdx + 1])
  : ''

await ci.preview({
  project,
  desc: 'Arch Linux 终端真机扫码预览',
  setting: {
    es6: true,
    minify: true,
  },
  qrcodeFormat: qrOutPath ? 'image' : 'terminal',
  qrcodeOutputDest: qrOutPath,
})
