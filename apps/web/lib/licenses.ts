const CREDIT = "Credit the creator and link to the license and the source.";
const NON_COMMERCIAL = "Personal, non-commercial use only.";
const SHARE_ALIKE = "If you share a changed version, such as an instrumental, use the same license.";

const NOTICES: Record<string, string> = {
  "CC BY": CREDIT,
  "CC BY-SA": `${CREDIT} ${SHARE_ALIKE}`,
  "CC BY-NC": `${CREDIT} ${NON_COMMERCIAL}`,
  "CC BY-NC-SA": `${CREDIT} ${NON_COMMERCIAL} ${SHARE_ALIKE}`,
  CC0: "No conditions. Crediting the creator is still good practice.",
  "Public domain": "No conditions. Crediting the creator is still good practice.",
};

export function licenseNotice(label: string | null | undefined): string {
  return (label && NOTICES[label]) || "Check the license at the source before using or sharing this song.";
}
