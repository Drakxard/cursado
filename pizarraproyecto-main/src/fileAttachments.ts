import type { MediaItem } from './storage/database'

/** File cards participate in the same geometry, connectors and exports as media. */
export function paintFileAttachment(ctx:CanvasRenderingContext2D,item:MediaItem & {rotation?:number},editingName=false) {
  ctx.save()
  ctx.translate(item.x+item.width/2,item.y+item.height/2)
  ctx.rotate(item.rotation??0)
  ctx.scale(item.width/280,item.height/76)
  ctx.translate(-140,-38)
  ctx.fillStyle='#eff6ff';ctx.strokeStyle='#2563eb';ctx.lineWidth=1.5
  ctx.beginPath();ctx.roundRect(0,0,280,76,10);ctx.fill();ctx.stroke()
  ctx.beginPath();ctx.rect(15,20,23,30);ctx.stroke()
  ctx.save();ctx.beginPath();ctx.rect(50,8,216,60);ctx.clip()
  ctx.fillStyle='#1e3a8a';ctx.font='600 15px system-ui'
  let label=item.name
  while(label.length>1&&ctx.measureText(label).width>212)label=label.slice(0,-2)+'…'
  if(!editingName)ctx.fillText(label,50,31)
  ctx.font='12px system-ui';ctx.fillText('Doble clic para descargar',50,53)
  ctx.restore();ctx.restore()
}
