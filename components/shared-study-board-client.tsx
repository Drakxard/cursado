'use client'
import { StudyTopicBoardOverlay } from './study-topic-board-overlay'

export function SharedStudyBoardClient({roomId,name}:{roomId:string;name:string}) {
  return <StudyTopicBoardOverlay boardId={`shared-${roomId}`} name={name} rootHandle={null} sharedRoomId={roomId} onClose={()=>location.assign('/estudio')} />
}
