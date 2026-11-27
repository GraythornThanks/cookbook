import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ci from 'miniprogram-ci'
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8'))
const appid = process.env.VITE_MP_APPID || ''
const privateKeyPath = resolve(
  process.cwd(),
  process.env.MP_PRIVATE_KEY_PATH || `.secrets/private.${appid}.key`,
)
const projectPath = resolve(process.cwd(), 'dist/build/mp-weixin')

if (!appid || appid === 'wx0000000000000000' || !existsSync(privateKeyPath)) {
  console.error(
    `[mp:upload] 请先在 .env.local 中填写 VITE_MP_APPID，并将上传私钥放入 .secrets/private.<appid>.key`,
  )
  process.exit(1)
}

if (!existsSync(projectPath)) {
  console.error('[mp:upload] 未找到小程序构建产物，请先执行 pnpm build:mp-weixin')
  process.exit(1)
}

const project = new ci.Project({
  appid,
  type: 'miniProgram',
  projectPath,
  privateKeyPath,
  ignores: ['node_modules/**/*'],
})

const uploadResult = await ci.upload({
  project,
  version: pkg.version,
  desc: process.env.MP_UPLOAD_DESC || `Release v${pkg.version} from Arch Linux`,
  setting: {
    es6: true,
    minify: true,
  },
})

console.log('[mp:upload] 上传成功，包体积报告：', uploadResult.subPackageInfo)
