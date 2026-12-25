const fs = require('node:fs');
const path = require('node:path');
const { episodeFromTranscript } = require('./content');

const root = path.resolve(__dirname, '..');
const sourceDirectory = path.join(root, 'transcript_original');
const outputDirectory = path.join(root, 'content');

const curatedTerms = `
photon|non-obvious word|fotón|A particle of light; used in its scientific sense.
phylum|non-obvious word|filo (biología)|A major category used to classify living things.
hypothesis|non-obvious word|hipótesis|A proposed explanation that can be tested.
corollary|non-obvious word|corolario|A result that follows naturally from an established idea.
paradigm|non-obvious word|paradigma|A model or pattern used to understand something.
postulate|non-obvious word|postulado|A claim accepted as a starting point for reasoning.
conjecture|non-obvious word|conjetura|An idea proposed without proof.
theorem|non-obvious word|teorema|A statement proved by mathematical reasoning.
anomaly|non-obvious word|anomalía|Something that differs from what is expected.
conundrum|non-obvious word|dilema|A confusing or difficult problem.
vortex|non-obvious word|vórtice|A mass of fluid or air spinning around a center.
turbulence|non-obvious word|turbulencia|Irregular, disturbed movement in a fluid or air.
catalyst|non-obvious word|catalizador|Something that speeds up or brings about a change.
isotope|non-obvious word|isótopo|A form of an element with a different number of neutrons.
quantum|non-obvious word|cuanto|A discrete amount in physics, especially energy.
equation|non-obvious word|ecuación|A mathematical statement that two expressions are equal.
algorithm|non-obvious word|algoritmo|A set of steps for solving a problem.
variable|non-obvious word|variable|A quantity or factor that can change.
particle|non-obvious word|partícula|A very small piece of matter.
orbit|non-obvious word|órbita|The curved path one object follows around another.
gravity|non-obvious word|gravedad|The force that attracts objects toward one another.
electron|non-obvious word|electrón|A negatively charged particle in an atom.
proton|non-obvious word|protón|A positively charged particle in an atom.
atom|non-obvious word|átomo|The smallest unit of an element that retains its properties.
molecule|non-obvious word|molécula|A group of atoms joined together.
entropy|non-obvious word|entropía|A measure of disorder or unavailable energy in a system.
velocity|non-obvious word|velocidad|The speed and direction of an object's motion.
plasma|non-obvious word|plasma|A state of matter made of electrically charged particles.
spectrum|non-obvious word|espectro|A range of related values, such as wavelengths or colors.
calculus|non-obvious word|cálculo|The branch of mathematics dealing with change and accumulation.
geometry|non-obvious word|geometría|The branch of mathematics concerned with shapes and space.
deduction|non-obvious word|deducción|Reasoning from general facts to a specific conclusion.
correlation|non-obvious word|correlación|A relationship in which two things vary together.
resonance|non-obvious word|resonancia|A strong response when a system is driven at a matching frequency.
amplification|non-obvious word|amplificación|An increase in the strength or size of something.
indeterminacy|non-obvious word|indeterminación|The quality of not being precisely determined.
polarization|non-obvious word|polarización|A separation into opposing sides or orientations.
permeability|non-obvious word|permeabilidad|The ability of a material to let fluid or a field pass through it.
capacitance|non-obvious word|capacitancia|A measure of a component's ability to store electric charge.
fragmentation|non-obvious word|fragmentación|The process of breaking into smaller parts.
decoupling|non-obvious word|desacoplamiento|Separating things that were previously connected.
instability|non-obvious word|inestabilidad|A tendency to change or fail to remain balanced.
renormalization|non-obvious word|renormalización|A method in physics for handling quantities at different scales.
nanocluster|non-obvious word|nanoclúster|A small cluster of atoms or molecules at nanometer scale.
manipulation|non-obvious word|manipulación|Skillful handling or control of an object or situation.
excitation|non-obvious word|excitación|A state in which a system has gained energy.
cruciferous|non-obvious word|crucífera|Belonging to the plant family that includes cabbage and broccoli.
equivalency|non-obvious word|equivalencia|The condition of having equal value or meaning.
permeable|non-obvious word|permeable|Allowing liquid or gas to pass through.
look at|phrasal verb|mirar|Direct your eyes or attention toward something.
looked at|phrasal verb|miró|Directed one's eyes or attention toward something.
looks at|phrasal verb|mira|Directs one's eyes or attention toward something.
find out|phrasal verb|averiguar|Discover information that was not known.
found out|phrasal verb|averiguó|Discovered information that was not known.
figure out|phrasal verb|descifrar|Understand or solve something through thought.
figured out|phrasal verb|descifró|Understood or solved something through thought.
work out|phrasal verb|resolver|Find a solution or reach a successful result.
worked out|phrasal verb|resolvió|Found a solution or reached a successful result.
come up with|phrasal verb|ocurrírsele|Think of or produce an idea or plan.
came up with|phrasal verb|se le ocurrió|Thought of or produced an idea or plan.
bring up|phrasal verb|mencionar|Start talking about a subject.
brought up|phrasal verb|mencionó|Started talking about a subject.
show up|phrasal verb|presentarse|Arrive or appear somewhere.
showed up|phrasal verb|se presentó|Arrived or appeared somewhere.
turn out|phrasal verb|resultar|Develop or be discovered in a particular way.
turned out|phrasal verb|resultó|Developed or was discovered in a particular way.
hang on|phrasal verb|esperar|Wait for a short time.
hold on|phrasal verb|esperar|Wait, often while something is being checked.
come on|phrasal verb|vamos|An informal prompt urging someone to act or continue.
get along|phrasal verb|llevarse bien|Have a friendly relationship.
get along with|phrasal verb|llevarse bien con|Have a friendly relationship with someone.
put up with|phrasal verb|soportar|Tolerate something unpleasant.
get over|phrasal verb|superar|Recover from an illness or emotional difficulty.
got over|phrasal verb|superó|Recovered from an illness or emotional difficulty.
take off|phrasal verb|despegar|Leave the ground, or suddenly become successful.
took off|phrasal verb|despegó|Left the ground, or suddenly became successful.
pick up|phrasal verb|recoger|Collect someone or something, or learn something informally.
picked up|phrasal verb|recogió|Collected someone or something, or learned something informally.
give up|phrasal verb|rendirse|Stop trying or stop doing something.
gave up|phrasal verb|se rindió|Stopped trying or stopped doing something.
break up|phrasal verb|romper|End a romantic relationship.
broke up|phrasal verb|rompió|Ended a romantic relationship.
make up|phrasal verb|inventar|Invent a story or excuse; also reconcile after an argument.
made up|phrasal verb|inventó|Invented a story or excuse; also reconciled after an argument.
go on|phrasal verb|continuar|Continue or happen.
went on|phrasal verb|continuó|Continued or happened.
go out|phrasal verb|salir|Leave home to socialize or go on a date.
went out|phrasal verb|salió|Left home to socialize or go on a date.
come back|phrasal verb|volver|Return to a place or situation.
came back|phrasal verb|volvió|Returned to a place or situation.
get back|phrasal verb|volver|Return to a place or resume something.
got back|phrasal verb|volvió|Returned to a place or resumed something.
look for|phrasal verb|buscar|Try to find someone or something.
looked for|phrasal verb|buscó|Tried to find someone or something.
look forward to|phrasal verb|tener ganas de|Feel pleased and excited about something that will happen.
check out|phrasal verb|echar un vistazo|Look at or examine something.
checked out|phrasal verb|echó un vistazo|Looked at or examined something.
run into|phrasal verb|encontrarse con|Meet someone unexpectedly.
ran into|phrasal verb|se encontró con|Met someone unexpectedly.
come across|phrasal verb|encontrarse con|Find or meet something unexpectedly.
came across|phrasal verb|se encontró con|Found or met something unexpectedly.
get rid of|phrasal verb|deshacerse de|Remove or discard something unwanted.
take care of|phrasal verb|ocuparse de|Look after someone or deal with something.
go through|phrasal verb|pasar por|Experience a difficult situation or examine something carefully.
went through|phrasal verb|pasó por|Experienced a difficult situation or examined something carefully.
put on|phrasal verb|ponerse|Place clothing on your body.
take off your|phrasal verb|quitarte|Remove an item of clothing.
turn down|phrasal verb|rechazar|Refuse an offer or request.
turned down|phrasal verb|rechazó|Refused an offer or request.
set up|phrasal verb|organizar|Arrange or establish something.
set it up|phrasal verb|organizarlo|Arrange or establish it.
break down|phrasal verb|averiarse|Stop working; a person may also lose emotional control.
broke down|phrasal verb|se averió|Stopped working; a person may also have lost emotional control.
calm down|phrasal verb|calmarse|Become less upset or excited.
cut it out|phrasal verb|dejar de hacerlo|Stop doing something annoying.
sit down|phrasal verb|sentarse|Move into a seated position.
stand up|phrasal verb|ponerse de pie|Rise to a standing position.
come over|phrasal verb|venir|Visit someone's home.
came over|phrasal verb|vino|Visited someone's home.
drop by|phrasal verb|pasar|Visit briefly and informally.
drop off|phrasal verb|dejar|Take someone or something to a place and leave them there.
head out|phrasal verb|salir|Leave a place, usually to go somewhere.
leave out|phrasal verb|omitir|Fail to include someone or something.
point out|phrasal verb|señalar|Draw attention to a fact or detail.
bring back|phrasal verb|devolver|Return something or cause a memory to return.
take back|phrasal verb|retirar|Withdraw a statement or return something.
put away|phrasal verb|guardar|Put something in its proper place.
throw away|phrasal verb|tirar|Discard something.
fill out|phrasal verb|rellenar|Complete a form by writing information on it.
fill in|phrasal verb|rellenar|Complete missing information on a form.
hand in|phrasal verb|entregar|Submit work to someone in authority.
hand out|phrasal verb|repartir|Distribute something to a group.
carry on|phrasal verb|seguir|Continue doing something.
keep up|phrasal verb|mantener el ritmo|Continue at the same speed or level.
slow down|phrasal verb|ir más despacio|Reduce speed or activity.
back off|phrasal verb|dar marcha atrás|Move away or stop pressuring someone.
get together|phrasal verb|reunirse|Meet socially or form a group.
put together|phrasal verb|armar|Assemble separate parts into a whole.
think over|phrasal verb|reflexionar sobre|Consider something carefully before deciding.
talk into|phrasal verb|convencer de|Persuade someone to do something.
talk out of|phrasal verb|disuadir de|Persuade someone not to do something.
go ahead|phrasal verb|adelante|Proceed or give permission to proceed.
make sense|collocation|tener sentido|Be understandable or logical.
take a look|collocation|echar un vistazo|Look at something briefly.
make a point|collocation|dejar claro|Express an idea clearly or emphasize it.
take place|collocation|tener lugar|Happen at a particular time or location.
make fun of|idiom|burlarse de|Mock or tease someone.
take advantage of|idiom|aprovecharse de|Use an opportunity or benefit from a situation.
take for granted|idiom|dar por sentado|Fail to appreciate something because it seems certain.
keep in mind|idiom|tener en cuenta|Remember or consider something.
give it a shot|idiom|intentarlo|Try something to see whether it works.
give someone a hard time|idiom|hacerle pasar un mal rato|Tease, criticize, or trouble someone.
get the hang of|idiom|pillarle el truco a|Learn how to do something through practice.
miss the point|idiom|no entender lo esencial|Fail to understand the most important idea.
on purpose|idiom|a propósito|Intentionally rather than by accident.
by accident|idiom|por accidente|Without intending to do it.
by the way|idiom|por cierto|A phrase used to introduce a related or additional point.
at least|collocation|al menos|No less than a stated amount; used to add a qualification.
as usual|collocation|como de costumbre|In the way that normally happens.
after all|idiom|después de todo|Used to add a reason or remind someone of a fact.
in common|collocation|en común|Shared by two or more people or things.
in trouble|collocation|en problemas|In a difficult situation or likely to be punished.
on my own|idiom|por mi cuenta|Alone or without help.
out of the question|idiom|impensable|Impossible or not allowed.
for a change|idiom|por variar|Unlike what usually happens.
in the first place|idiom|en primer lugar|Used to explain the original reason or situation.
no big deal|idiom|no es para tanto|Something that is not important or difficult.
never mind|idiom|no importa|Used to say something is not important or should be forgotten.
not at all|idiom|en absoluto|A strong way to say no or that something did not happen.
so far|idiom|hasta ahora|Up to the present time.
right away|idiom|enseguida|Immediately or without delay.
in a row|idiom|seguidos|One after another without interruption.
at the moment|idiom|en este momento|At the present time.
as a matter of fact|idiom|de hecho|Used to introduce a fact that may be surprising.
the point is|idiom|la cuestión es|Used to state the main idea.
I know|informal expression|ya lo sé|Used to show recognition or agreement with what was said.
I don't know|informal expression|no lo sé|Used to say that one does not have the information.
you know|informal expression|ya sabes|A conversational phrase that appeals to shared knowledge.
I think|informal expression|creo que|A phrase used to express an opinion or belief.
I guess|informal expression|supongo que|An informal way to express an uncertain opinion.
I suppose|informal expression|supongo que|A way to express a tentative or reluctant opinion.
of course|collocation|por supuesto|Used to agree or state something expected.
make sure|collocation|asegurarse|Check or do something so that an outcome is certain.
right now|collocation|ahora mismo|At this exact time or without delay.
how about|informal expression|¿qué tal si...?|A phrase used to make a suggestion.
just in case|idiom|por si acaso|As a precaution against something that might happen.
as well|collocation|también|In addition to something else.
each other|collocation|el uno al otro|Used when two or more people do the same thing mutually.
look like|phrasal verb|parecerse a|Have a similar appearance or seem to be something.
looked like|phrasal verb|parecía|Had a similar appearance or seemed to be something.
sound like|phrasal verb|sonar como|Seem likely or have a particular sound.
seem to|collocation|parecer|Appear to be or do something.
have to|collocation|tener que|Be required or obliged to do something.
would like|collocation|quisiera|A polite way to say what someone wants.
take a break|collocation|tomarse un descanso|Stop an activity for a short time to rest.
take a chance|idiom|arriesgarse|Do something despite the possibility of failure.
have a point|idiom|tener razón|Say something that is valid or worth considering.
for sure|informal expression|seguro|Used to say that something is certain.
too much|collocation|demasiado|More than is wanted or needed.
a little bit|collocation|un poco|A small amount or degree.
one more|collocation|uno más|An additional one.
in fact|collocation|de hecho|Used to emphasize or add accurate information.
by myself|idiom|solo|Alone or without help from another person.
on your own|idiom|por tu cuenta|Without help from another person.
no matter|idiom|no importa|Used to say that something does not change a result.
to be fair|idiom|siendo justos|Used to introduce a balanced or reasonable point.
that is why|collocation|por eso|Introduces the reason for a result.
let me|informal expression|déjame|Used before offering to do something or asking to speak.
`.trim().split(/\r?\n/).map((line) => {
 const [expression, category, equivalentEs, definitionEn] = line.split('|');
 return { expression, category, equivalentEs, definitionEn };
});

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesTerm(block, expression) {
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRegExp(expression)})(?=$|[^\\p{L}\\p{N}])`, 'iu');
  const match = pattern.exec(block.text);
  return match ? match[2] : null;
}

function contextualize(term, block, foundExpression) {
  const lower = block.text.toLocaleLowerCase();
  const index = lower.indexOf(foundExpression.toLocaleLowerCase());
  const before = lower.slice(Math.max(0, index - 45), index);
  const context = lower.slice(index, index + 90);
  if (term.expression === 'come on' && /^come on\s+in\b/.test(context)) {
    return { equivalentEs: 'pasa', explanationEs: 'Invitación informal a entrar.' };
  }
  if (['make up', 'made up'].includes(term.expression)) {
    if (/^(make|made) up\s+for\b/.test(context)) {
      return { equivalentEs: 'compensar', explanationEs: 'Aquí expresa reparar o equilibrar una falta.' };
    }
    if (/^(make|made) up\s+with\b/.test(context) || /make up again\b/.test(context)) {
      return { equivalentEs: 'reconciliarse', explanationEs: 'Aquí significa poner fin a un desacuerdo.' };
    }
  }
  if (['take off', 'took off'].includes(term.expression) &&
      /\b(shirt|pants|trousers|shoes|coat|jacket|clothes|dress)\b/.test(context)) {
    return { equivalentEs: 'quitarse', explanationEs: 'Se refiere a quitarse una prenda.' };
  }
  if (['go out', 'went out'].includes(term.expression) &&
      /\b(heat|light|lights|power|electricity|fire|candle)\s+$/.test(before)) {
    return { equivalentEs: 'apagarse', explanationEs: 'Aquí indica que una luz, llama o suministro dejó de funcionar.' };
  }
  if (['go out', 'went out'].includes(term.expression) && /^((go|went) out)\s+with\b/.test(context)) {
    return { equivalentEs: 'salir con', explanationEs: 'Se refiere a salir con alguien, a menudo en una cita.' };
  }
  if (['break up', 'broke up'].includes(term.expression) && /^((break|broke) up)\s+with\b/.test(context)) {
    return { equivalentEs: 'terminar con', explanationEs: 'Se refiere a poner fin a una relación.' };
  }
  if (term.expression === 'get back' && /^get back\s+together\b/.test(context)) {
    return { equivalentEs: 'volver con', explanationEs: 'Se refiere a retomar una relación.' };
  }
  if (['pick up', 'picked up'].includes(term.expression) && /\b(phone|call)\b/.test(context)) {
    return { equivalentEs: 'contestar', explanationEs: 'Se refiere a responder una llamada.' };
  }
  if (['turn down', 'turned down'].includes(term.expression) &&
      /\b(volume|radio|music|sound)\b/.test(context)) {
    return { equivalentEs: 'bajar', explanationEs: 'Se refiere a reducir el volumen.' };
  }
  if (['work out', 'worked out'].includes(term.expression) &&
      /\b(gym|weights|treadmill|exercise)\b/.test(context)) {
    return { equivalentEs: 'entrenar', explanationEs: 'Aquí significa hacer ejercicio.' };
  }
  if (term.expression === 'look at' && /\b(hard look|look at the evidence|look at things)\b/.test(context)) {
    return { equivalentEs: 'examinar', explanationEs: 'Aquí significa analizar o considerar algo.' };
  }
  return {};
}

const categoryPriority = new Map([
  ['non-obvious word', 0],
  ['idiom', 1],
  ['collocation', 2],
  ['phrasal verb', 3],
  ['informal expression', 4]
]);
const prioritizedTerms = [...curatedTerms].sort((left, right) =>
  categoryPriority.get(left.category) - categoryPriority.get(right.category) ||
  right.expression.length - left.expression.length
);

function main() {
  const files = fs.readdirSync(sourceDirectory)
    .filter((filename) => /^s\d{2}e\d{2}-.+\.md$/i.test(filename))
    .sort();
  const episodes = files.map((filename) =>
    episodeFromTranscript(filename, fs.readFileSync(path.join(sourceDirectory, filename), 'utf8')));
  const bySeason = new Map();
  for (const episode of episodes) {
    const found = [];
    const used = new Set();
    for (const term of prioritizedTerms) {
      const hit = episode.blocks
        .map((block) => ({ block, expression: matchesTerm(block, term.expression) }))
        .find((candidate) => candidate.expression);
      if (!hit || used.has(term.expression.toLowerCase())) continue;
      const overlaps = found.some((entry) =>
        entry.sourceBlockId === hit.block.id &&
        (entry.expression.toLocaleLowerCase().includes(hit.expression.toLocaleLowerCase()) ||
          hit.expression.toLocaleLowerCase().includes(entry.expression.toLocaleLowerCase()))
      );
      if (overlaps) continue;
      used.add(term.expression.toLowerCase());
      const context = contextualize(term, hit.block, hit.expression);
      found.push({
        id: `${episode.id}-v${String(found.length + 1).padStart(2, '0')}`,
        sourceBlockId: hit.block.id,
        expression: hit.expression,
        categories: [term.category],
        definitionEn: term.definitionEn,
        equivalentEs: context.equivalentEs || term.equivalentEs,
        ...(context.explanationEs ? { explanationEs: context.explanationEs } : {}),
        reviewStatus: 'reviewed'
      });
      if (found.length === 8) break;
    }
    if (found.length < 5) {
      throw new Error(`${episode.id} matched only ${found.length} reviewed candidates: ${found.map((entry) => entry.expression).join(', ')}`);
    }
    if (!bySeason.has(episode.season)) bySeason.set(episode.season, []);
    bySeason.get(episode.season).push({
      episodeId: episode.id,
      translations: [],
      vocabulary: found,
      notApplicableBlockIds: []
    });
  }
  fs.mkdirSync(outputDirectory, { recursive: true });
  for (const [season, seasonEpisodes] of bySeason) {
    const data = { schemaVersion: 1, season, episodes: seasonEpisodes };
    const filename = `season-${String(season).padStart(2, '0')}-learning.json`;
    fs.writeFileSync(path.join(outputDirectory, filename), `${JSON.stringify(data, null, 2)}\n`);
  }
  console.log(`Wrote curated vocabulary for ${episodes.length} source episodes.`);
}

main();
