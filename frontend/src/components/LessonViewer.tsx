"use client";

import Image from "next/image";
import { PublicLesson } from "@/types/course";
import { RichTextContent } from "@/components/editor/RichTextContent";

interface LessonViewerProps {
  lesson: PublicLesson;
}

export function LessonViewer({ lesson }: LessonViewerProps) {
  return (
    <div className="animate-fade-in w-full">
      <h2 className="mb-6 text-2xl font-bold text-[var(--kid-text)] md:text-3xl">{lesson.title}</h2>

      {lesson.type === "video" && lesson.mediaUrl && (
        <div className="media-frame mb-6 bg-black">
          <video src={lesson.mediaUrl} controls playsInline className="w-full" />
        </div>
      )}

      {lesson.type === "audio" && lesson.mediaUrl && (
        <div className="media-frame mb-6 p-6">
          <audio src={lesson.mediaUrl} controls className="w-full" />
        </div>
      )}

      {lesson.type === "image" && lesson.mediaUrl && (
        <div className="media-frame relative mx-auto mb-6 max-w-2xl p-2">
          <Image
            src={lesson.mediaUrl}
            alt={lesson.mediaCaption ?? lesson.title}
            width={800}
            height={500}
            className="mx-auto rounded-lg object-contain"
            unoptimized
          />
          {lesson.mediaCaption && (
            <p className="mt-2 text-center text-sm text-[var(--kid-muted)]">{lesson.mediaCaption}</p>
          )}
        </div>
      )}

      {lesson.content && (
        <RichTextContent
          html={lesson.content}
          className="theme-panel rounded-xl p-6 text-[var(--text-secondary)] leading-relaxed"
        />
      )}
    </div>
  );
}
