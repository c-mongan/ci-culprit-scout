import type {
  CommitInput,
  ErrorInput,
  FileChange,
} from "../extractors/commit-signals";

type UnknownRecord = Record<string, unknown>;

export interface CommitExtractorInput {
  commits: CommitInput[];
  error: ErrorInput;
}

export function normalizeCommitExtractorInput(input: unknown): CommitExtractorInput {
  if (!isRecord(input)) {
    throw new Error("Commit extractor input must be an object.");
  }

  const error = normalizeErrorInput(input.error);
  const rawCommits = normalizeArray(input.commits, "Input must include a commits array.");
  const commitFilesBySha = isRecord(input.commitFilesBySha) ? input.commitFilesBySha : null;

  const commits = rawCommits.map((rawCommit) => {
    if (!isRecord(rawCommit)) {
      throw new Error("Each commit must be an object.");
    }

    if (Array.isArray(rawCommit.files)) {
      return normalizeCommit(rawCommit, rawCommit.files);
    }

    const sha = normalizeString(rawCommit.sha, "Each commit must include a sha.");
    const mappedFiles = commitFilesBySha?.[sha];
    if (Array.isArray(mappedFiles)) {
      return normalizeCommit(rawCommit, mappedFiles);
    }

    if (Array.isArray(input.files)) {
      throw new Error(
        "Top-level compare files are aggregate across the whole compare range. Enrich each commit with its own files via the commit detail API before running extract-commit-data."
      );
    }

    throw new Error(
      `Commit ${sha} is missing file data. Provide commit.files or commitFilesBySha[sha].`
    );
  });

  return { commits, error };
}

function normalizeCommit(rawCommit: UnknownRecord, rawFiles: unknown[]): CommitInput {
  const nestedCommit = isRecord(rawCommit.commit) ? rawCommit.commit : null;
  const nestedAuthor = nestedCommit && isRecord(nestedCommit.author) ? nestedCommit.author : null;

  const message =
    typeof rawCommit.message === "string"
      ? rawCommit.message
      : normalizeString(nestedCommit?.message, "Each commit must include a message.");

  const timestamp =
    typeof rawCommit.timestamp === "string"
      ? normalizeTimestamp(rawCommit.timestamp, "Each commit must include a valid timestamp.")
      : normalizeTimestamp(nestedAuthor?.date, "Each commit must include a valid timestamp.");

  const author =
    typeof rawCommit.author === "string"
      ? rawCommit.author
      : normalizeString(nestedAuthor?.name, "Each commit must include an author.");

  return {
    sha: normalizeString(rawCommit.sha, "Each commit must include a sha."),
    author,
    message: message.split("\n")[0]?.trim() ?? "",
    timestamp,
    files: rawFiles.map(normalizeFileChange),
  };
}

function normalizeFileChange(rawFile: unknown): FileChange {
  if (!isRecord(rawFile)) {
    throw new Error("Each file change must be an object.");
  }

  const path =
    typeof rawFile.path === "string"
      ? rawFile.path
      : normalizeString(rawFile.filename, "Each file change must include a path or filename.");

  return {
    path,
    additions: normalizeNumber(rawFile.additions, "Each file change must include additions."),
    deletions: normalizeNumber(rawFile.deletions, "Each file change must include deletions."),
  };
}

function normalizeErrorInput(rawError: unknown): ErrorInput {
  if (!isRecord(rawError)) {
    throw new Error("Input must include an error object.");
  }

  return {
    message: normalizeString(rawError.message, "Error input must include a message."),
    filePaths: normalizeArray(rawError.filePaths, "Error input must include filePaths.")
      .map((value) => normalizeString(value, "Error filePaths entries must be strings.")),
  };
}

function normalizeArray(value: unknown, message: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(message);
  }
  return value;
}

function normalizeString(value: unknown, message: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(message);
  }
  return value;
}

function normalizeNumber(value: unknown, message: string): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    throw new Error(message);
  }
  return value;
}

function normalizeTimestamp(value: unknown, message: string): string {
  const timestamp = normalizeString(value, message);

  if (Number.isNaN(new Date(timestamp).getTime())) {
    throw new Error(message);
  }

  return timestamp;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}
