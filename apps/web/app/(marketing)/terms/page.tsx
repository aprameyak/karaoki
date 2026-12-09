import { DraftNotice, PageHeader, Prose } from "@/components/marketing/page-header";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Terms of service",
  description: "The rules for using Karaoki, including what you may upload.",
  path: "/terms",
});

export default function TermsPage() {
  return (
    <>
      <PageHeader title="Terms of service" />
      <DraftNotice />
      <Prose>
        <h2>Using Karaoki</h2>
        <p>
          Karaoki is a tool for processing audio that you have the right to use. You are responsible for the files you
          upload and for how you use the results.
        </p>
        <h2>Rights in your uploads</h2>
        <p>
          Before processing each file you must confirm that you own it or have permission to use it. Removing vocals
          from a recording does <strong>not</strong> remove the copyright in the music or the recording.
        </p>
        <h2>Free songs from other sources</h2>
        <p>
          Karaoki can search the Internet Archive for songs that their uploaders have marked with a Creative Commons
          or public domain license, and add a copy to your private library. Karaoki does not own, host publicly,
          endorse or check these songs. The license information comes from the person who uploaded each song and may
          be wrong or change. You are responsible for reading the license, following its conditions, such as crediting
          the creator, and for not sharing or selling a song unless its license allows it. Songs under licenses that
          forbid changes are not offered, because separating vocals changes the recording.
        </p>
        <h2>What is not allowed</h2>
        <ul>
          <li>Uploading content you do not have the right to process.</li>
          <li>Sharing, publishing or selling processed copyrighted songs.</li>
          <li>Trying to bypass plan limits, rate limits or security controls.</li>
          <li>Uploading files that contain malware or are designed to harm the service.</li>
        </ul>
        <h2>Limits</h2>
        <p>Karaoki is free to use. Each account has monthly processing, storage and file-size limits. Limits may change with notice.</p>
        <h2>Removal and suspension</h2>
        <p>We may remove content and suspend accounts that violate these terms or that are the subject of a valid copyright notice.</p>
        <h2>No warranty</h2>
        <p>
          Separation quality varies by song. The service is provided as is, without a guarantee of any particular result
          and without a guarantee that any song found through search is correctly licensed. Nothing on this site is legal
          advice.
        </p>
      </Prose>
    </>
  );
}
