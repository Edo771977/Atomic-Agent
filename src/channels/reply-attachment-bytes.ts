export { readAdmittedFile as readReplyAttachment } from "../tools/read-scope/read-admitted-file.js";

export class AttachmentWithheld extends Error {
  constructor() { super("Session policy withheld the attachment"); }
}
