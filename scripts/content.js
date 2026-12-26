const path = require('node:path');
const crypto = require('node:crypto');

const FILENAME = /^s(\d{2})e(\d{2})-(.+)\.md$/i;
const TRANSLATION_STATUSES = new Set(['reviewed', 'machine_generated', 'uncertain', 'missing']);
const VOCABULARY_STATUSES = new Set(['reviewed', 'draft', 'uncertain']);
const TRANSLATABLE_BLOCK_TYPES = new Set(['dialogue', 'scene_heading', 'stage_direction']);
const CONTEXT_BLOCK_TYPES = new Set(['scene_heading', 'stage_direction']);
const VOCABULARY_CATEGORIES = new Set([
  'phrasal verb', 'idiom', 'advanced vocabulary'
]);
const CANONICAL_VOCABULARY_EXPRESSIONS = {
  'broke up': 'break up',
  'broke down': 'break down',
  'brought up': 'bring up',
  'brought home': 'bring home',
  'figured out': 'figure out',
  'found out': 'find out',
  'made up': 'make up',
  'picked up': 'pick up',
  'ran into': 'run into',
  'turned out': 'turn out',
  'went out': 'go out',
  'went out with': 'go out with',
  'went through': 'go through',
  'worked out': 'work out',
  'came up with': 'come up with',
  'came across': 'come across',
  'gave up': 'give up',
  'gave in': 'give in',
  'took off': 'take off',
  'checked out': 'check out',
  'fell in love': 'fall in love',
  'winds up': 'wind up',
  'walking out': 'walk out',
  'gets off work': 'get off work',
  'made my point': 'make my point',
  'fill these out': 'fill out',
  'made up for': 'make up for',
  'made up with': 'make up with'
};
const EXTENDED_VOCABULARY_EXPRESSIONS = {
  'make up': /\b(?:make|makes|made|making)\s+up\s+(?:for|with|of|my mind|your mind|his mind|her mind|their mind|our mind)\b/i,
  'pick up': /\b(?:pick|picks|picked|picking)\s+up\s+(?:on|where|the pieces)\b/i,
  'go through': /\b(?:go|goes|went|going)\s+through\s+with\b/i,
  'go out': /\b(?:go|goes|went|going)\s+out\s+(?:with|on a limb|of town)\b/i,
  'get along': /\b(?:get|gets|got|getting)\s+along\s+with\b/i
};
const EXPECTED_CORPUS_EPISODES = 231;
const EXPECTED_SEASON_ONE_EPISODES = 17;
const EXPECTED_SEASON_ONE_DIALOGUE_BLOCKS = 4168;
const PILOT_VOCABULARY_MINIMUM = 51;
const VOCABULARY_COVERAGE_REVIEW_CATEGORIES = {
  phrasalVerbs: 'phrasal verb',
  idioms: 'idiom'
};

function episodeFromTranscript(filename, source) {
  const match = FILENAME.exec(path.basename(filename));
  if (!match) {
    throw new Error(`Unsupported transcript filename: ${filename}`);
  }

  const season = Number(match[1]);
  const episodeNumber = Number(match[2]);
  const episodeId = `s${String(season).padStart(2, '0')}e${String(episodeNumber).padStart(2, '0')}`;
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/);
  const titleLine = lines.find((line) => line.startsWith('# ')) || '';
  const titleMatch = /^# .+?:\s*(.+)$/.exec(titleLine);
  if (!titleMatch) {
    throw new Error(`Missing episode title in ${filename}`);
  }

  const blocks = [];
  let sequence = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const sourceLine = lines[index];
    const trimmed = sourceLine.trim();
    if (!trimmed || trimmed === '---' || trimmed.startsWith('# ') || trimmed.startsWith('*Written by ')) {
      continue;
    }

    let type;
    let text;
    let speaker;
    const dialogue = /^\*\*([^*]+):\*\*\s*(.*)$/.exec(trimmed);
    const scene = /^## Scene:\s*(.*)$/i.exec(trimmed);

    if (scene) {
      type = 'scene_heading';
      text = scene[1];
    } else if (dialogue && !/^Following a\b/i.test(dialogue[1])) {
      type = 'dialogue';
      speaker = dialogue[1];
      text = dialogue[2];
    } else {
      type = 'stage_direction';
      text = trimmed
        .replace(/^\*\*(.*)\*\*$/, '$1')
        .replace(/^\*(.*)\*$/, '$1')
        .replace(/^\(|\)$/g, '');
    }

    sequence += 1;
    blocks.push({
      id: `${episodeId}-b${String(sequence).padStart(5, '0')}`,
      sequence,
      type,
      text,
      ...(speaker ? { speaker } : {}),
      sourceLineNumber: index + 1,
      sourceLine
    });
  }

  return {
    id: episodeId,
    season,
    episodeNumber,
    title: titleMatch[1].trim(),
    sourceFile: path.basename(filename),
    sourceSha256: crypto.createHash('sha256').update(source, 'utf8').digest('hex'),
    contentVersion: 1,
    completeness: {
      status: 'incomplete',
      translationStatus: 'not_provided',
      contextStatus: 'not_provided',
      vocabularyStatus: 'not_provided'
    },
    translations: [],
    notApplicableBlockIds: [],
    vocabulary: [],
    blocks
  };
}

function reviewedSpanishSupport(entry) {
  return (typeof entry?.equivalentEs === 'string' && entry.equivalentEs.trim()) ||
    (typeof entry?.explanationEs === 'string' && entry.explanationEs.trim());
}

function vocabularyExpressionOccurs(text, expression) {
  const escaped = expression.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(text);
}

function hasUsableTranslation(record) {
  return ['reviewed', 'machine_generated'].includes(record?.reviewStatus) &&
    typeof record.text === 'string' && Boolean(record.text.trim());
}

function hasExhaustiveVocabularyReview(review, episode, entries, requireEmptyReviewNote = false) {
  if (review?.reviewStatus !== 'reviewed' || review.exhaustive !== true ||
      review.sourceSha256 !== episode.sourceSha256 ||
      (requireEmptyReviewNote && entries.length === 0 &&
        (typeof review.zeroEntryReviewNote !== 'string' ||
          !review.zeroEntryReviewNote.trim()))) {
    return false;
  }
  const expectedBlockIds = episode.blocks.map((block) => block.id);
  const expectedEntryIds = entries.map((entry) => entry.id);
  const hashIds = (ids) => crypto.createHash('sha256').update(ids.join('\n'), 'utf8').digest('hex');
  return review.reviewedBlockCount === expectedBlockIds.length &&
    review.reviewedBlockIdsSha256 === hashIds(expectedBlockIds) &&
    review.reviewedEntryCount === expectedEntryIds.length &&
    review.reviewedEntryIdsSha256 === hashIds(expectedEntryIds);
}

function getVocabularyCategoryCoverage(episode) {
  const vocabulary = Array.isArray(episode.vocabulary) ? episode.vocabulary : [];
  const review = episode.vocabularyCoverageReview || {};
  return Object.fromEntries(Object.entries(VOCABULARY_COVERAGE_REVIEW_CATEGORIES)
    .map(([reviewKey, category]) => {
      const entries = vocabulary.filter((entry) => entry?.categories?.includes(category));
      const unresolvedEntryIds = entries.filter((entry) =>
        entry.reviewStatus !== 'reviewed' || !reviewedSpanishSupport(entry)
      ).map((entry) => entry.id || '(missing ID)');
      return [reviewKey, {
        reviewComplete: hasExhaustiveVocabularyReview(
          review[reviewKey], episode, entries, reviewKey === 'idioms'
        ),
        entryCount: entries.length,
        reviewedEntryCount: entries.length - unresolvedEntryIds.length,
        unresolvedEntryIds
      }];
    }));
}

function getEpisodeCoverage(episode) {
  const blocks = Array.isArray(episode.blocks) ? episode.blocks : [];
  const translations = Array.isArray(episode.translations) ? episode.translations : [];
  const vocabulary = Array.isArray(episode.vocabulary) ? episode.vocabulary : [];
  const notApplicable = Array.isArray(episode.notApplicableBlockIds) ? episode.notApplicableBlockIds : [];
  const translationCounts = new Map();
  for (const record of translations) {
    if (typeof record?.blockId === 'string') {
      translationCounts.set(record.blockId, (translationCounts.get(record.blockId) || 0) + 1);
    }
  }
  const translationByBlock = new Map(translations
    .filter((record) => typeof record?.blockId === 'string')
    .map((record) => [record.blockId, record]));
  const exactlyTranslated = (block) => {
    const record = translationByBlock.get(block.id);
    return translationCounts.get(block.id) === 1 &&
      hasUsableTranslation(record);
  };
  const dialogueBlocks = blocks.filter((block) => block.type === 'dialogue');
  const contextBlocks = blocks.filter((block) => CONTEXT_BLOCK_TYPES.has(block.type));
  const availableDialogueTranslationCount = dialogueBlocks.filter(exactlyTranslated).length;
  const machineGeneratedDialogueTranslationCount = dialogueBlocks.filter((block) => {
    const record = translationByBlock.get(block.id);
    return exactlyTranslated(block) && record.reviewStatus === 'machine_generated';
  }).length;
  const reviewedDialogueTranslationCount = dialogueBlocks.filter((block) => {
    const record = translationByBlock.get(block.id);
    return exactlyTranslated(block) && record.reviewStatus === 'reviewed';
  }).length;
  const availableContextTranslationCount = contextBlocks.filter(exactlyTranslated).length;
  const unresolvedContextBlockIds = contextBlocks
    .filter((block) => !notApplicable.includes(block.id) && !exactlyTranslated(block))
    .map((block) => block.id);
  const reviewedVocabularyCount = vocabulary.filter((entry) =>
    entry?.reviewStatus === 'reviewed' && Boolean(reviewedSpanishSupport(entry))
  ).length;
  const dialogueComplete = availableDialogueTranslationCount === dialogueBlocks.length;
  const contextComplete = unresolvedContextBlockIds.length === 0;
  const vocabularyCategoryCoverage = getVocabularyCategoryCoverage(episode);
  const pilotVocabularyMinimumPassed = episode.id !== 's01e01' ||
    vocabulary.length >= PILOT_VOCABULARY_MINIMUM;
  const vocabularyComplete = Object.values(vocabularyCategoryCoverage)
    .every((category) => category.reviewComplete && category.unresolvedEntryIds.length === 0) &&
    pilotVocabularyMinimumPassed;

  return {
    dialogueBlockCount: dialogueBlocks.length,
    contextBlockCount: contextBlocks.length,
    availableDialogueTranslationCount,
    machineGeneratedDialogueTranslationCount,
    reviewedDialogueTranslationCount,
    availableContextTranslationCount,
    unresolvedContextBlockIds,
    reviewedVocabularyCount,
    vocabularyCategoryCoverage,
    pilotVocabularyMinimumPassed,
    dialogueComplete,
    contextComplete,
    vocabularyComplete,
    completeness: {
      status: vocabularyComplete ? 'complete' : 'incomplete',
      translationStatus: dialogueComplete ? 'complete' : (translations.length ? 'incomplete' : 'not_provided'),
      contextStatus: contextComplete ? 'complete' :
        (translations.length || notApplicable.length ? 'incomplete' : 'not_provided'),
      vocabularyStatus: vocabularyComplete ? 'complete' : (vocabulary.length ? 'incomplete' : 'not_provided')
    }
  };
}

function validateEpisodes(episodes) {
  const errors = [];
  if (!Array.isArray(episodes)) return ['Episodes must be an array'];

  const episodeIds = new Set();
  const blockIds = new Set();
  const vocabularyIds = new Set();
  let previous = null;

  for (const episode of episodes) {
    if (!episode || typeof episode !== 'object' || Array.isArray(episode)) {
      errors.push('Invalid episode record');
      continue;
    }
    if (typeof episode.id !== 'string' || !episode.id) {
      errors.push('Episode without an ID');
      continue;
    }
    if (episodeIds.has(episode.id)) errors.push(`Duplicate episode ID: ${episode.id}`);
    episodeIds.add(episode.id);
    if (!episode.title) errors.push(`Missing title: ${episode.id}`);
    if (!Number.isInteger(episode.season) || !Number.isInteger(episode.episodeNumber) ||
        !new RegExp(`^s${String(episode.season).padStart(2, '0')}e${String(episode.episodeNumber).padStart(2, '0')}$`).test(episode.id)) {
      errors.push(`Invalid season/episode identity: ${episode.id}`);
    }
    if (previous && (episode.season < previous.season ||
      (episode.season === previous.season && episode.episodeNumber <= previous.episodeNumber))) {
      errors.push(`Episodes are not in strict season/episode order at ${episode.id}`);
    }
    previous = episode;

    if (!Array.isArray(episode.blocks)) {
      errors.push(`Blocks must be an array in ${episode.id}`);
      continue;
    }
    if (!Array.isArray(episode.translations)) {
      errors.push(`Translations must be an array in ${episode.id}`);
      episode.translations = [];
    }
    if (!Array.isArray(episode.vocabulary)) {
      errors.push(`Vocabulary must be an array in ${episode.id}`);
      episode.vocabulary = [];
    }
    if (!Array.isArray(episode.notApplicableBlockIds)) {
      errors.push(`notApplicableBlockIds must be an array in ${episode.id}`);
      episode.notApplicableBlockIds = [];
    }

    const localBlocks = new Set();
    const blocksById = new Map();
    const sequences = new Set();
    const vocabularySenses = new Set();
    for (const block of episode.blocks) {
      if (!block || typeof block !== 'object' || typeof block.id !== 'string' || !block.id) {
        errors.push(`Invalid source block in ${episode.id}`);
        continue;
      }
      if (blockIds.has(block.id)) errors.push(`Duplicate block ID: ${block.id}`);
      blockIds.add(block.id);
      if (localBlocks.has(block.id)) errors.push(`Duplicate block ID in ${episode.id}: ${block.id}`);
      localBlocks.add(block.id);
      blocksById.set(block.id, block);
      if (!block.id.startsWith(`${episode.id}-b`)) errors.push(`Misaligned source block ID in ${episode.id}: ${block.id}`);
      if (sequences.has(block.sequence)) errors.push(`Duplicate sequence in ${episode.id}: ${block.sequence}`);
      sequences.add(block.sequence);
      if (block.type !== 'dialogue' && !CONTEXT_BLOCK_TYPES.has(block.type)) {
        errors.push(`Unsupported source block type in ${episode.id}: ${block.id}`);
      }
      if (typeof block.text !== 'string' || (block.type !== 'dialogue' && !block.text.trim())) {
        errors.push(`Invalid or empty ${block.type} block: ${block.id}`);
      }
      if (block.type === 'dialogue' && (typeof block.speaker !== 'string' || !block.speaker.trim())) {
        errors.push(`Dialogue without speaker: ${block.id}`);
      }
    }

    const translatedBlockIds = new Set();
    for (const translation of episode.translations) {
      if (!translation || typeof translation !== 'object' || Array.isArray(translation)) {
        errors.push(`Invalid translation record in ${episode.id}`);
        continue;
      }
      const blockId = translation.blockId;
      if (typeof blockId !== 'string' || !blockId) {
        errors.push(`Translation without a source block ID in ${episode.id}`);
        continue;
      }
      if (!localBlocks.has(blockId)) {
        errors.push(`Orphan translation in ${episode.id}: ${blockId}`);
      } else if (!TRANSLATABLE_BLOCK_TYPES.has(blocksById.get(blockId).type)) {
        errors.push(`Misaligned translation in ${episode.id}: ${blockId}`);
      }
      if (translation.episodeId !== undefined && translation.episodeId !== episode.id) {
        errors.push(`Misaligned translation episode in ${episode.id}: ${blockId}`);
      }
      if (!TRANSLATION_STATUSES.has(translation.reviewStatus)) {
        errors.push(`Invalid translation status in ${episode.id}: ${blockId}`);
      }
      if (['reviewed', 'machine_generated'].includes(translation.reviewStatus) &&
          (typeof translation.text !== 'string' || !translation.text.trim())) {
        errors.push(`Available translation has no text in ${episode.id}: ${blockId}`);
      }
      if (translation.text !== undefined && typeof translation.text !== 'string') {
        errors.push(`Invalid translation text in ${episode.id}: ${blockId}`);
      }
      if (translatedBlockIds.has(blockId)) errors.push(`Duplicate translation in ${episode.id}: ${blockId}`);
      translatedBlockIds.add(blockId);
    }

    const notApplicableIds = new Set();
    for (const blockId of episode.notApplicableBlockIds) {
      if (typeof blockId !== 'string' || !blockId) {
        errors.push(`Invalid not-applicable block ID in ${episode.id}`);
        continue;
      }
      if (notApplicableIds.has(blockId)) errors.push(`Duplicate not-applicable block ID in ${episode.id}: ${blockId}`);
      notApplicableIds.add(blockId);
      if (!localBlocks.has(blockId)) {
        errors.push(`Orphan not-applicable block ID in ${episode.id}: ${blockId}`);
      } else if (!CONTEXT_BLOCK_TYPES.has(blocksById.get(blockId).type)) {
        errors.push(`Invalid not-applicable block type in ${episode.id}: ${blockId}`);
      }
      if (translatedBlockIds.has(blockId)) {
        errors.push(`Block is both translated and not applicable in ${episode.id}: ${blockId}`);
      }
    }

    for (const entry of episode.vocabulary) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        errors.push(`Invalid vocabulary record in ${episode.id}`);
        continue;
      }
      if (typeof entry.id === 'string' && entry.id) {
        if (vocabularyIds.has(entry.id)) errors.push(`Duplicate vocabulary ID: ${entry.id}`);
        vocabularyIds.add(entry.id);
      }
      const coveredCategories = Array.isArray(entry.categories)
        ? entry.categories.filter((category) => VOCABULARY_CATEGORIES.has(category))
        : [];
      if (coveredCategories.length &&
          typeof entry.expression === 'string' && typeof entry.definitionEn === 'string') {
        const normalizedExpression = entry.expression.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
        const expressionKey = CANONICAL_VOCABULARY_EXPRESSIONS[normalizedExpression] ||
          normalizedExpression;
        const definitionKey = entry.definitionEn.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
        const senseKey = `${expressionKey}|${definitionKey}`;
        if (vocabularySenses.has(senseKey)) {
          errors.push(
            `Duplicate vocabulary expression and sense in ${episode.id}: ${entry.expression}`
          );
        }
        vocabularySenses.add(senseKey);
      }
      if (typeof entry.sourceBlockId !== 'string' || !entry.sourceBlockId) {
        errors.push(`Vocabulary entry without a source block ID in ${episode.id}: ${entry.id || '(missing ID)'}`);
      } else if (!localBlocks.has(entry.sourceBlockId)) {
        errors.push(`Orphan vocabulary entry in ${episode.id}: ${entry.id || entry.sourceBlockId}`);
      } else if (typeof entry.expression === 'string' &&
          !vocabularyExpressionOccurs(
            blocksById.get(entry.sourceBlockId).text,
            (typeof entry.sourceForm === 'string' && entry.sourceForm.trim())
              ? entry.sourceForm.trim() : entry.expression.trim()
          )) {
        errors.push(`Vocabulary expression does not occur in ${episode.id} block ${entry.sourceBlockId}: ${entry.id || '(missing ID)'}`);
      } else if (coveredCategories.includes('phrasal verb') &&
          EXTENDED_VOCABULARY_EXPRESSIONS[entry.expression.trim().toLocaleLowerCase()]
            ?.test(blocksById.get(entry.sourceBlockId).text)) {
        errors.push(
          `Vocabulary expression is a shorter subphrase of a distinct expression in ` +
          `${episode.id} block ${entry.sourceBlockId}: ${entry.expression}`
        );
      }
      if (entry.sourceForm !== undefined &&
          (typeof entry.sourceForm !== 'string' || !entry.sourceForm.trim() ||
          entry.sourceForm.length > 60 || /[\r\n]/.test(entry.sourceForm))) {
        errors.push(`Invalid vocabulary source form in ${episode.id}: ${entry.id || '(missing ID)'}`);
      }
      if (typeof entry.id !== 'string' || !entry.id ||
          typeof entry.expression !== 'string' || !entry.expression.trim() ||
          entry.expression.length > 60 || /[\r\n]/.test(entry.expression) ||
          !Array.isArray(entry.categories) || !entry.categories.length ||
          entry.categories.some((category) => !VOCABULARY_CATEGORIES.has(category)) ||
          typeof entry.definitionEn !== 'string' || !entry.definitionEn.trim() ||
          !reviewedSpanishSupport(entry) ||
          !VOCABULARY_STATUSES.has(entry.reviewStatus)) {
        errors.push(`Incomplete vocabulary record in ${episode.id}: ${entry.id || '(missing ID)'}`);
      }
    }

    const coverageReview = episode.vocabularyCoverageReview;
    for (const [reviewKey, category] of Object.entries(VOCABULARY_COVERAGE_REVIEW_CATEGORIES)) {
      const categoryEntries = episode.vocabulary.filter((entry) =>
        entry?.categories?.includes(category));
      if (!hasExhaustiveVocabularyReview(
        coverageReview?.[reviewKey], episode, categoryEntries, reviewKey === 'idioms'
      )) {
        errors.push(
          `Missing exhaustive ${category} coverage review in ${episode.id}; ` +
          'set reviewStatus to "reviewed" and exhaustive to true after checking the full source'
        );
      }
    }
  }

  for (const episode of episodes) {
    if (episode && Array.isArray(episode.blocks) && Array.isArray(episode.translations) &&
        Array.isArray(episode.vocabulary) && Array.isArray(episode.notApplicableBlockIds)) {
      episode.completeness = getEpisodeCoverage(episode).completeness;
    }
  }
  return errors;
}

function applyLearningContent(episodes, learningContent) {
  if (!learningContent || learningContent.schemaVersion !== 1 || !Array.isArray(learningContent.episodes)) {
    throw new Error('Learning content must use schemaVersion 1 and contain an episodes array');
  }
  const byId = new Map(episodes.map((episode) => [episode.id, episode]));
  const seenEpisodeIds = new Set();
  for (const record of learningContent.episodes) {
    if (!record || typeof record !== 'object' || typeof record.episodeId !== 'string' ||
        !record.episodeId || seenEpisodeIds.has(record.episodeId)) {
      throw new Error(`Invalid or duplicate learning-content episode: ${record?.episodeId || '(missing ID)'}`);
    }
    seenEpisodeIds.add(record.episodeId);
    const episode = byId.get(record.episodeId);
    if (!episode) throw new Error(`Orphan learning-content episode: ${record.episodeId}`);
    if (learningContent.season && episode.season !== learningContent.season) {
      throw new Error(`Learning-content episode ${record.episodeId} does not belong to season ${learningContent.season}`);
    }
    if (!Array.isArray(record.translations) || !Array.isArray(record.vocabulary) ||
        !Array.isArray(record.notApplicableBlockIds)) {
      throw new Error(`Learning content for ${record.episodeId} must contain translations, vocabulary, and notApplicableBlockIds arrays`);
    }
    episode.translations = record.translations;
    episode.notApplicableBlockIds = record.notApplicableBlockIds;
    episode.vocabulary = record.vocabulary;
    episode.vocabularyCoverageReview = record.vocabularyCoverageReview;
  }

  for (const episode of episodes) {
    episode.translations = episode.translations || [];
    episode.notApplicableBlockIds = episode.notApplicableBlockIds || [];
    episode.vocabulary = episode.vocabulary || [];
    episode.completeness = getEpisodeCoverage(episode).completeness;
  }
  return episodes;
}

function validateLearningContentCoverage(episodes, learningContent, season) {
  if (!learningContent || learningContent.schemaVersion !== 1 ||
      !Array.isArray(learningContent.episodes)) {
    throw new Error('Learning content must use schemaVersion 1 and contain an episodes array');
  }
  if (learningContent.season !== season) {
    throw new Error(`Learning content must declare season ${season}`);
  }
  const expectedIds = new Set(episodes.filter((episode) => episode.season === season)
    .map((episode) => episode.id));
  const actualIds = new Set();
  for (const record of learningContent.episodes) {
    if (!record || typeof record !== 'object' || typeof record.episodeId !== 'string' ||
        !record.episodeId || actualIds.has(record.episodeId)) {
      throw new Error(`Invalid or duplicate learning-content episode: ${record?.episodeId || '(missing ID)'}`);
    }
    actualIds.add(record.episodeId);
  }
  const missing = [...expectedIds].filter((id) => !actualIds.has(id));
  const extra = [...actualIds].filter((id) => !expectedIds.has(id));
  if (missing.length || extra.length) {
    throw new Error(
      `Learning content coverage mismatch for season ${season}: ` +
      `${missing.length ? `missing ${missing.join(', ')}` : ''}` +
      `${missing.length && extra.length ? '; ' : ''}` +
      `${extra.length ? `unexpected ${extra.join(', ')}` : ''}`
    );
  }
  const episodesById = new Map(episodes.map((episode) => [episode.id, episode]));
  const incompleteReviews = learningContent.episodes.filter((record) => {
    const episode = episodesById.get(record.episodeId);
    return Object.entries(VOCABULARY_COVERAGE_REVIEW_CATEGORIES)
      .some(([reviewKey, category]) => {
        const categoryEntries = (record.vocabulary || []).filter((entry) =>
          entry?.categories?.includes(category));
        return !episode ||
          !hasExhaustiveVocabularyReview(
            record.vocabularyCoverageReview?.[reviewKey],
            episode,
            categoryEntries,
            reviewKey === 'idioms'
          );
      });
  }).map((record) => record.episodeId);
  if (incompleteReviews.length) {
    throw new Error(
      `Learning content for season ${season} is missing exhaustive phrasal-verb/idiom review ` +
      `records for ${incompleteReviews.join(', ')}`
    );
  }
}

function createCompletenessReport(episodes) {
  const seasonOneEpisodes = episodes.filter((episode) => episode.season === 1);
  const perEpisode = episodes.map((episode) => {
    const coverage = getEpisodeCoverage(episode);
    const blocksById = new Map(episode.blocks.map((block) => [block.id, block]));
    const dialogueBlocks = episode.blocks.filter((block) => block.type === 'dialogue');
    const contextBlocks = episode.blocks.filter((block) => CONTEXT_BLOCK_TYPES.has(block.type));
    const translations = Array.isArray(episode.translations) ? episode.translations : [];
    const vocabulary = Array.isArray(episode.vocabulary) ? episode.vocabulary : [];
    const translatedBlockCounts = new Map();
    for (const record of translations) {
      if (typeof record?.blockId === 'string') {
        translatedBlockCounts.set(record.blockId, (translatedBlockCounts.get(record.blockId) || 0) + 1);
      }
    }
    const byBlock = new Map(translations
      .filter((record) => typeof record?.blockId === 'string')
      .map((record) => [record.blockId, record]));
    const missingTranslationBlockIds = dialogueBlocks.filter((block) => {
      const record = byBlock.get(block.id);
      return translatedBlockCounts.get(block.id) !== 1 || !hasUsableTranslation(record);
    }).map((block) => block.id);
    const uncertainTranslationBlockIds = dialogueBlocks.filter((block) => {
      const record = byBlock.get(block.id);
      return record?.reviewStatus === 'uncertain' ||
        (record && !['reviewed', 'machine_generated', 'missing'].includes(record.reviewStatus));
    }).map((block) => block.id);
    const translatedContextBlockIds = contextBlocks.filter((block) =>
      translatedBlockCounts.get(block.id) === 1 &&
      hasUsableTranslation(byBlock.get(block.id))
    ).map((block) => block.id);
    const notApplicableContextBlockIds = contextBlocks
      .filter((block) => episode.notApplicableBlockIds?.includes(block.id))
      .map((block) => block.id);
    const orphanTranslationBlockIds = translations.filter((record) =>
      !blocksById.has(record?.blockId)
    ).map((record) => record?.blockId ?? null);
    const misalignedTranslationBlockIds = translations.filter((record) => {
      const block = blocksById.get(record?.blockId);
      return (block && !TRANSLATABLE_BLOCK_TYPES.has(block.type)) ||
        (record?.episodeId !== undefined && record.episodeId !== episode.id);
    }).map((record) => record?.blockId ?? null);
    const duplicateTranslationBlockIds = translations
      .map((record) => record?.blockId)
      .filter((id, index, all) => typeof id === 'string' && all.indexOf(id) !== index);
    const orphanVocabularyIds = vocabulary.filter((entry) =>
      !blocksById.has(entry?.sourceBlockId)
    ).map((entry) => entry?.id ?? null);
    const duplicateVocabularyIds = vocabulary
      .map((entry) => entry?.id)
      .filter((id, index, all) => typeof id === 'string' && all.indexOf(id) !== index);
    return {
      episodeId: episode.id,
      sourceFile: episode.sourceFile,
      dialogueBlockCount: dialogueBlocks.length,
      translationRecordCount: translations.length,
      availableDialogueTranslationCount: coverage.availableDialogueTranslationCount,
      machineGeneratedDialogueTranslationCount: coverage.machineGeneratedDialogueTranslationCount,
      reviewedDialogueTranslationCount: coverage.reviewedDialogueTranslationCount,
      exactDialogueCoverage: coverage.dialogueComplete,
      missingTranslationBlockIds,
      uncertainTranslationBlockIds,
      orphanTranslationBlockIds,
      duplicateTranslationBlockIds,
      misalignedTranslationBlockIds,
      contextBlockCount: contextBlocks.length,
      translatedContextBlockCount: translatedContextBlockIds.length,
      availableContextTranslationCount: coverage.availableContextTranslationCount,
      translatedContextBlockIds,
      notApplicableContextBlockCount: notApplicableContextBlockIds.length,
      notApplicableContextBlockIds,
      unresolvedContextBlockIds: coverage.unresolvedContextBlockIds,
      vocabularyEntryCount: vocabulary.length,
      vocabularyCategoryCounts: Object.fromEntries(
        [...VOCABULARY_CATEGORIES].map((category) => [
          category,
          vocabulary.filter((entry) => entry.categories?.includes(category)).length
        ])
      ),
      reviewedVocabularyEntryCount: coverage.reviewedVocabularyCount,
      vocabularyCoverageReview: coverage.vocabularyCategoryCoverage,
      orphanVocabularyIds,
      duplicateVocabularyIds,
      status: coverage.completeness.status,
      translationStatus: coverage.completeness.translationStatus,
      contextStatus: coverage.completeness.contextStatus,
      vocabularyStatus: coverage.completeness.vocabularyStatus
    };
  });

  const seasonEpisodeCounts = [...new Set(episodes.map((episode) => episode.season))]
    .sort((left, right) => left - right)
    .map((season) => ({
      season,
      episodeCount: episodes.filter((episode) => episode.season === season).length
    }));
  const seasonOneDialogueBlocks = seasonOneEpisodes.flatMap((episode) =>
    episode.blocks.filter((block) => block.type === 'dialogue')
  );
  const seasonOneReportEpisodes = perEpisode.filter((episode) => episode.episodeId.startsWith('s01'));
  const seasonOneReviewedDialogueCount = seasonOneReportEpisodes.reduce((sum, episode) =>
    sum + episode.reviewedDialogueTranslationCount, 0);
  const seasonOneAvailableDialogueCount = seasonOneReportEpisodes.reduce((sum, episode) =>
    sum + episode.availableDialogueTranslationCount, 0);
  const seasonOneMachineGeneratedDialogueCount = seasonOneReportEpisodes.reduce((sum, episode) =>
    sum + episode.machineGeneratedDialogueTranslationCount, 0);
  const seasonOneReviewedVocabularyCount = seasonOneReportEpisodes.reduce((sum, episode) =>
    sum + episode.reviewedVocabularyEntryCount, 0);
  const countValues = (values) => {
    const counts = new Map();
    for (const value of values) {
      if (typeof value === 'string') counts.set(value, (counts.get(value) || 0) + 1);
    }
    return [...counts.entries()].filter(([, count]) => count > 1).map(([value]) => value);
  };
  const allDuplicateTranslationIds = countValues(episodes.flatMap((episode) =>
    episode.translations.map((record) => record?.blockId)));
  const allDuplicateVocabularyIds = countValues(episodes.flatMap((episode) =>
    episode.vocabulary.map((entry) => entry?.id)));
  const duplicateSourceBlockIds = countValues(episodes.flatMap((episode) =>
    episode.blocks.map((block) => block?.id)));
  const duplicateEpisodeIds = countValues(episodes.map((episode) => episode.id));
  const allOrphanTranslationIds = perEpisode.flatMap((episode) => episode.orphanTranslationBlockIds);
  const allOrphanVocabularyIds = perEpisode.flatMap((episode) => episode.orphanVocabularyIds);
  const allMisalignedTranslationIds = perEpisode.flatMap((episode) => episode.misalignedTranslationBlockIds);
  const exactDialogueCoverage = seasonOneReportEpisodes.length === EXPECTED_SEASON_ONE_EPISODES &&
    seasonOneReportEpisodes.every((episode) => episode.exactDialogueCoverage);
  const contextCoveragePassed = seasonOneReportEpisodes.length === EXPECTED_SEASON_ONE_EPISODES &&
    seasonOneReportEpisodes.every((episode) => episode.unresolvedContextBlockIds.length === 0);
  const vocabularyCoveragePassed = episodes.length === EXPECTED_CORPUS_EPISODES &&
    episodes.every((episode) => getEpisodeCoverage(episode).vocabularyComplete);
  const alignmentPassed = allDuplicateTranslationIds.length === 0 &&
    allDuplicateVocabularyIds.length === 0 &&
    duplicateSourceBlockIds.length === 0 &&
    duplicateEpisodeIds.length === 0 &&
    allOrphanTranslationIds.length === 0 &&
    allOrphanVocabularyIds.length === 0 &&
    allMisalignedTranslationIds.length === 0;
  const gates = {
    corpus: {
      passed: episodes.length === EXPECTED_CORPUS_EPISODES &&
        seasonOneEpisodes.length === EXPECTED_SEASON_ONE_EPISODES,
      expectedEpisodeCount: EXPECTED_CORPUS_EPISODES,
      actualEpisodeCount: episodes.length,
      expectedSeasonOneEpisodeCount: EXPECTED_SEASON_ONE_EPISODES,
      actualSeasonOneEpisodeCount: seasonOneEpisodes.length
    },
    dialogue: {
      passed: seasonOneDialogueBlocks.length === EXPECTED_SEASON_ONE_DIALOGUE_BLOCKS &&
        seasonOneAvailableDialogueCount === EXPECTED_SEASON_ONE_DIALOGUE_BLOCKS &&
        exactDialogueCoverage,
      expectedDialogueBlockCount: EXPECTED_SEASON_ONE_DIALOGUE_BLOCKS,
      actualDialogueBlockCount: seasonOneDialogueBlocks.length,
      availableDialogueTranslationCount: seasonOneAvailableDialogueCount,
      machineGeneratedDialogueTranslationCount: seasonOneMachineGeneratedDialogueCount,
      reviewedDialogueTranslationCount: seasonOneReviewedDialogueCount,
      exactCoverage: exactDialogueCoverage
    },
    contextCoverage: {
      passed: contextCoveragePassed,
      unresolvedContextBlockCount: seasonOneReportEpisodes.reduce((sum, episode) =>
        sum + episode.unresolvedContextBlockIds.length, 0)
    },
    vocabulary: {
      passed: vocabularyCoveragePassed,
      pilotEntryMinimum: PILOT_VOCABULARY_MINIMUM,
      pilotEntryCount: episodes.find((episode) => episode.id === 's01e01')?.vocabulary.length || 0,
      pilotEntryMinimumPassed:
        (episodes.find((episode) => episode.id === 's01e01')?.vocabulary.length || 0) >=
        PILOT_VOCABULARY_MINIMUM,
      reviewedEpisodeCount: episodes.filter((episode) =>
        getEpisodeCoverage(episode).vocabularyComplete).length,
      expectedEpisodeCount: EXPECTED_CORPUS_EPISODES,
      totalEntryCount: episodes.reduce((sum, episode) => sum + episode.vocabulary.length, 0),
      reviewedVocabularyCount: seasonOneReviewedVocabularyCount,
      reviewedPhrasalVerbCount: seasonOneEpisodes.reduce((sum, episode) =>
        sum + getEpisodeCoverage(episode).vocabularyCategoryCoverage.phrasalVerbs.reviewedEntryCount, 0),
      reviewedIdiomCount: seasonOneEpisodes.reduce((sum, episode) =>
        sum + getEpisodeCoverage(episode).vocabularyCategoryCoverage.idioms.reviewedEntryCount, 0),
      everyEpisodeReviewedBothCategories: vocabularyCoveragePassed
    },
    alignment: {
      passed: alignmentPassed,
      duplicateTranslationCount: allDuplicateTranslationIds.length,
      duplicateVocabularyCount: allDuplicateVocabularyIds.length,
      duplicateSourceBlockCount: duplicateSourceBlockIds.length,
      duplicateEpisodeCount: duplicateEpisodeIds.length,
      orphanTranslationCount: allOrphanTranslationIds.length,
      orphanVocabularyCount: allOrphanVocabularyIds.length,
      misalignedTranslationCount: allMisalignedTranslationIds.length
    }
  };
  gates.seasonOne = {
    passed: gates.corpus.passed && gates.vocabulary.passed &&
      gates.vocabulary.pilotEntryMinimumPassed && gates.alignment.passed,
    status: gates.corpus.passed && gates.vocabulary.passed &&
      gates.vocabulary.pilotEntryMinimumPassed && gates.alignment.passed
      ? 'complete' : 'incomplete'
  };

  return {
    schemaVersion: 3,
    translationCoveragePolicy: 'human-reviewed-or-machine-generated',
    episodeCount: episodes.length,
    seasonOneEpisodeCount: seasonOneEpisodes.length,
    expected: {
      corpusEpisodeCount: EXPECTED_CORPUS_EPISODES,
      seasonOneEpisodeCount: EXPECTED_SEASON_ONE_EPISODES,
      seasonOneDialogueBlockCount: EXPECTED_SEASON_ONE_DIALOGUE_BLOCKS
    },
    seasonEpisodeCounts,
    totals: {
      sourceBlocks: episodes.reduce((sum, episode) => sum + episode.blocks.length, 0),
      dialogueBlocks: episodes.reduce((sum, episode) =>
        sum + episode.blocks.filter((block) => block.type === 'dialogue').length, 0),
      seasonOneDialogueBlocks: seasonOneDialogueBlocks.length,
      translationRecords: episodes.reduce((sum, episode) => sum + episode.translations.length, 0),
      availableTranslationRecords: episodes.reduce((sum, episode) =>
        sum + episode.translations.filter(hasUsableTranslation).length, 0),
      machineGeneratedTranslationRecords: episodes.reduce((sum, episode) =>
        sum + episode.translations.filter((item) => item.reviewStatus === 'machine_generated' &&
          typeof item.text === 'string' && item.text.trim()).length, 0),
      reviewedTranslationRecords: episodes.reduce((sum, episode) =>
        sum + episode.translations.filter((item) => item.reviewStatus === 'reviewed' &&
          typeof item.text === 'string' && item.text.trim()).length, 0),
      reviewedDialogueTranslations: seasonOneReviewedDialogueCount,
      availableDialogueTranslations: seasonOneAvailableDialogueCount,
      machineGeneratedDialogueTranslations: seasonOneMachineGeneratedDialogueCount,
      vocabularyRecords: episodes.reduce((sum, episode) => sum + episode.vocabulary.length, 0),
      reviewedVocabularyRecords: episodes.reduce((sum, episode) =>
        sum + episode.vocabulary.filter((item) => item.reviewStatus === 'reviewed' &&
          Boolean(reviewedSpanishSupport(item))).length, 0),
      seasonOneReviewedVocabularyRecords: seasonOneReviewedVocabularyCount,
      vocabularyCategoryCounts: Object.fromEntries(
        [...VOCABULARY_CATEGORIES].map((category) => [
          category,
          episodes.reduce((sum, episode) => sum + episode.vocabulary.filter((entry) =>
            entry.categories?.includes(category)).length, 0)
        ])
      )
    },
    gates,
    diagnostics: {
      duplicateEpisodeIds,
      duplicateSourceBlockIds,
      duplicateTranslationBlockIds: allDuplicateTranslationIds,
      duplicateVocabularyIds: allDuplicateVocabularyIds,
      orphanTranslationBlockIds: allOrphanTranslationIds,
      orphanVocabularyIds: allOrphanVocabularyIds,
      misalignedTranslationBlockIds: allMisalignedTranslationIds
    },
    seasonOneStatus: gates.seasonOne.status,
    incompleteEpisodeCount: perEpisode.filter((episode) => episode.status !== 'complete').length,
    episodes: perEpisode
  };
}

module.exports = {
  episodeFromTranscript,
  validateEpisodes,
  applyLearningContent,
  validateLearningContentCoverage,
  createCompletenessReport,
  getEpisodeCoverage,
  hasUsableTranslation,
  EXPECTED_CORPUS_EPISODES,
  EXPECTED_SEASON_ONE_EPISODES,
  EXPECTED_SEASON_ONE_DIALOGUE_BLOCKS,
  PILOT_VOCABULARY_MINIMUM
};
