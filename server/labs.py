from datetime import datetime, timezone
from io import BytesIO
from uuid import UUID, uuid4

import httpx
from flask import g, jsonify, request, send_file
from postgrest.exceptions import APIError as DatabaseError
from storage3.exceptions import StorageApiError

from app import app
from db import supabase
from documents import DocumentError, extract_document

BUCKET = 'zecelafp-homework'
MIME_TYPES = {'markdown': 'text/markdown', 'text': 'text/plain', 'pdf': 'application/pdf'}


class LabError(Exception):
    def __init__(self, message, status=503):
        super().__init__(message)
        self.status = status


@app.errorhandler(LabError)
def lab_error(error):
    return jsonify(error=str(error)), error.status


def execute(query):
    try:
        return query.execute().data
    except DatabaseError as error:
        code = str(error.code)
        if code in {'PGRST205', '42P01', 'PGRST204', '42703'}:
            app.logger.error('Lab schema is missing or outdated. Apply server/labs.sql to the configured Supabase project.')
            raise LabError('Lab storage has not been set up yet.') from error
        if code == '42501':
            app.logger.error('Lab database access denied. Check the backend service-role key and the grants in server/labs.sql.')
            raise LabError('The server does not have permission to access saved labs.') from error
        if code in {'PGRST301', 'PGRST302', 'PGRST303'}:
            app.logger.error('Lab database credentials were rejected. Check the backend Supabase key.')
            raise LabError('The server could not authenticate with lab storage.') from error
        app.logger.error('Lab database query failed; provider error code: %s', code)
        raise LabError('Your lab could not be saved or loaded. Please retry.') from error
    except httpx.TimeoutException as error:
        app.logger.warning('Lab database request timed out.')
        raise LabError('Lab storage took too long to respond. Please retry.') from error
    except httpx.HTTPError as error:
        app.logger.warning('Lab database connection failed (%s).', type(error).__name__)
        raise LabError('The server cannot reach lab storage right now. Please retry shortly.') from error


def identifier(value):
    try:
        return str(UUID(value)) if isinstance(value, str) else None
    except ValueError:
        return None


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def owned_labs():
    return supabase().table('labs').select('*').eq('user_id', g.user.id)


def get_lab(lab_id):
    lab_id = identifier(lab_id)
    if not lab_id:
        raise LabError('Lab not found.', 404)
    rows = execute(owned_labs().eq('id', lab_id))
    if not rows:
        raise LabError('Lab not found.', 404)
    return rows[0]


def require_revision(lab, revision):
    if type(revision) is not int or revision != lab['revision']:
        raise LabError('This lab changed in another request or tab. Reopen it before continuing.', 409)


def update_lab(lab, fields):
    rows = execute(supabase().table('labs').update({**fields, 'updated_at': timestamp()})
                   .eq('id', lab['id']).eq('user_id', g.user.id).eq('revision', lab['revision']))
    if not rows:
        raise LabError('This lab changed in another tab. Reopen it before continuing.', 409)
    return rows[0]


def save_review(lab, review):
    # Preserve the reviewed snapshot even if the student edits while the mentor responds.
    # One row per revision prevents retried requests from inflating the report.
    execute(supabase().table('lab_review_events').upsert({
        'lab_id': lab['id'], 'user_id': g.user.id, 'revision': lab['revision'],
        'homework_path': lab['homework_path'], 'code': lab['code'], **review,
    }, on_conflict='lab_id,revision', ignore_duplicates=True))
    return update_lab(lab, {'review': review})


def runs_for_lab(lab_id):
    return execute(supabase().table('lab_runs').select('*').eq('lab_id', lab_id)
                   .eq('user_id', g.user.id).order('created_at', desc=True))


def discussion_run(lab):
    rows = execute(supabase().table('lab_runs').select('*').eq('lab_id', lab['id'])
                   .eq('user_id', g.user.id).eq('revision', lab['revision']))
    if rows:
        return rows[0]
    if not (lab.get('review') or {}).get('complete') or not lab.get('homework_path'):
        raise LabError('Finish your solution and wait for the mentor review first.', 409)
    execute(supabase().table('lab_runs').upsert({
        'lab_id': lab['id'], 'user_id': g.user.id, 'revision': lab['revision'],
        'code': lab['code'], 'homework': lab['homework'], 'homework_path': lab['homework_path'],
    }, on_conflict='lab_id,revision', ignore_duplicates=True))
    rows = execute(supabase().table('lab_runs').select('*').eq('lab_id', lab['id'])
                   .eq('user_id', g.user.id).eq('revision', lab['revision']))
    if not rows:
        raise LabError('The discussion could not be saved. Please retry.')
    return rows[0]


def save_turns(run, turns):
    require_revision(get_lab(run['lab_id']), run['revision'])
    complete = len(turns) == 3 and all(turn['attempts'] and turn['attempts'][-1]['assessment'] == 'correct' for turn in turns)
    rows = execute(supabase().table('lab_runs').update({
        'turns': turns, 'version': run['version'] + 1,
        'completed_at': timestamp() if complete else None,
    }).eq('id', run['id']).eq('user_id', g.user.id).eq('version', run['version']))
    if not rows:
        raise LabError('The discussion changed in another tab. Reopen the lab to continue.', 409)
    return rows[0]


@app.get('/labs')
def list_labs():
    rows = execute(supabase().table('labs').select('id,title,revision,review,created_at,updated_at')
                   .eq('user_id', g.user.id).order('updated_at', desc=True))
    completed = execute(supabase().table('lab_runs').select('lab_id,revision,completed_at')
                        .eq('user_id', g.user.id).not_.is_('completed_at', 'null'))
    finished = {(run['lab_id'], run['revision']) for run in completed}
    for lab in rows:
        lab['completed'] = (lab['id'], lab['revision']) in finished
    return jsonify(labs=rows)


@app.post('/labs')
def create_lab():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get('title'), str) or not 1 <= len(data['title'].strip()) <= 120:
        return jsonify(error='Give the lab a name of up to 120 characters.'), 400
    # A client-generated ID makes a retry safe if the first response was lost.
    lab_id = identifier(data.get('id'))
    if not lab_id:
        return jsonify(error='A valid lab ID is required.'), 400
    execute(supabase().table('labs').upsert({
        'id': lab_id, 'user_id': g.user.id, 'title': data['title'].strip(),
    }, on_conflict='id', ignore_duplicates=True))
    return jsonify(lab=get_lab(lab_id)), 201


@app.get('/labs/<uuid:lab_id>')
def load_lab(lab_id):
    lab = get_lab(str(lab_id))
    return jsonify(lab=lab, runs=runs_for_lab(lab['id']))


@app.put('/labs/<uuid:lab_id>')
def save_lab(lab_id):
    lab = get_lab(str(lab_id))
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get('code'), str) or len(data['code']) > 20000:
        return jsonify(error='Code must contain at most 20,000 characters.'), 400
    title = data.get('title', lab['title'])
    if not isinstance(title, str) or not 1 <= len(title.strip()) <= 120:
        return jsonify(error='Give the lab a name of up to 120 characters.'), 400
    if data['code'] == lab['code'] and title.strip() == lab['title']:
        return jsonify(lab=lab)
    require_revision(lab, data.get('revision'))
    lab = update_lab(lab, {'code': data['code'], 'title': title.strip(),
                           'revision': lab['revision'] + 1, 'review': None})
    return jsonify(lab=lab)


@app.post('/labs/<uuid:lab_id>/homework')
def save_homework(lab_id):
    lab = get_lab(str(lab_id))
    try:
        revision = int(request.form.get('revision', ''))
    except ValueError:
        return jsonify(error='Save the lab before uploading homework.'), 400
    require_revision(lab, revision)
    files = list(request.files.items(multi=True))
    if len(files) != 1 or files[0][0] != 'file' or not files[0][1].filename:
        return jsonify(error='Upload exactly one homework file.'), 400
    file = files[0][1]
    try:
        document = extract_document(file)
    except DocumentError as error:
        return jsonify(error=str(error)), error.status
    file.stream.seek(0)
    path = f"{g.user.id}/{lab['id']}/{uuid4()}"
    storage = supabase().storage.from_(BUCKET)
    try:
        storage.upload(path, file.stream.read(), file_options={
            'content-type': MIME_TYPES[document['type']], 'upsert': 'false',
        })
    except (StorageApiError, httpx.HTTPError) as error:
        raise LabError('The homework file could not be saved. Please retry.') from error
    try:
        lab = update_lab(lab, {'homework': document, 'homework_path': path,
                               'revision': lab['revision'] + 1, 'review': None})
    except LabError as error:
        if error.status == 409:
            try:
                storage.remove([path])
            except (StorageApiError, httpx.HTTPError):
                pass
        raise
    return jsonify(lab=lab)


@app.get('/labs/<uuid:lab_id>/file')
@app.get('/labs/<uuid:lab_id>/runs/<uuid:run_id>/file')
def download_homework(lab_id, run_id=None):
    lab = get_lab(str(lab_id))
    source = lab
    if run_id:
        rows = execute(supabase().table('lab_runs').select('homework,homework_path')
                       .eq('id', str(run_id)).eq('lab_id', lab['id']).eq('user_id', g.user.id))
        if not rows:
            raise LabError('Homework file not found.', 404)
        source = rows[0]
    if not source.get('homework_path') or not source.get('homework'):
        raise LabError('Homework file not found.', 404)
    try:
        content = supabase().storage.from_(BUCKET).download(source['homework_path'])
    except (StorageApiError, httpx.HTTPError) as error:
        raise LabError('The homework file could not be loaded. Please retry.') from error
    response = send_file(BytesIO(content), mimetype=MIME_TYPES[source['homework']['type']],
                        as_attachment=True, download_name=source['homework']['name'])
    response.headers['X-Content-Type-Options'] = 'nosniff'
    return response


REVIEW_CATEGORIES = {
    'syntax': ('Syntax', 'Check indentation, brackets and statement endings before following the algorithm.'),
    'logic': ('Logic', 'Trace a small input by hand and compare each intermediate result with what you expect.'),
    'types': ('Types & values', 'Check what kind of value each function receives and returns before using it.'),
    'runtime': ('Runtime risks', 'Check whether names exist, indices are valid and operations are defined for the current values.'),
    'edge_cases': ('Edge cases', 'Try empty, single-item and boundary inputs that the homework allows.'),
    'requirements': ('Requirements', 'Compare each implemented behavior with the exact homework requirements.'),
    'other': ('Other issues', 'Revisit the highlighted code and explain its intended behavior in your own words.'),
}
REVIEW_EVENT_FIELDS = 'id,revision,status,category,message,hint,lines,complete,created_at'


def completed_run(lab_id, run_id):
    lab = get_lab(str(lab_id))
    rows = execute(supabase().table('lab_runs').select('*').eq('id', str(run_id))
                   .eq('lab_id', lab['id']).eq('user_id', g.user.id))
    if not rows:
        raise LabError('Lab review not found.', 404)
    run = rows[0]
    if not run['completed_at']:
        raise LabError('Complete the three mentor questions to unlock your lab review.', 409)
    return run


def review_start_revision(run):
    previous = execute(supabase().table('lab_runs').select('revision')
                       .eq('lab_id', run['lab_id']).eq('user_id', g.user.id)
                       .lt('revision', run['revision']).not_.is_('completed_at', 'null')
                       .order('revision', desc=True).limit(1))
    return previous[0]['revision'] if previous else -1


def review_events_query(run, start_revision, fields=REVIEW_EVENT_FIELDS):
    return (supabase().table('lab_review_events').select(fields)
            .eq('lab_id', run['lab_id']).eq('user_id', g.user.id)
            .eq('homework_path', run['homework_path'])
            .gt('revision', start_revision).lte('revision', run['revision'])
            .lte('created_at', run['completed_at']))


@app.get('/labs/<uuid:lab_id>/runs/<uuid:run_id>/review')
def lab_review_report(lab_id, run_id):
    run = completed_run(lab_id, run_id)
    start_revision = review_start_revision(run)
    events = []
    offset = 0
    while True:
        page = execute(review_events_query(run, start_revision).order('revision').range(offset, offset + 199))
        events.extend(page)
        if len(page) < 200:
            break
        offset += 200
    counts = {category: 0 for category in REVIEW_CATEGORIES}
    for event in events:
        if event['status'] == 'error':
            category = event['category'] if event['category'] in counts else 'other'
            counts[category] += 1
    categories = sorted([{'id': key, 'label': label, 'count': counts[key], 'practice': practice}
                         for key, (label, practice) in REVIEW_CATEGORIES.items()],
                        key=lambda item: -item['count'])
    highest = max(counts.values(), default=0)
    turns = run['turns']
    return jsonify(
        run=run, events=events, categories=categories,
        most_frequent=[item['id'] for item in categories if highest and item['count'] == highest],
        summary={
            'recorded_checks': len(events), 'flagged_checks': sum(counts.values()),
            'guidance_checks': sum(event['status'] == 'hint' for event in events),
            'positive_checks': sum(event['status'] == 'good' for event in events),
            'questions': len(turns), 'answer_attempts': sum(len(turn['attempts']) for turn in turns),
            'first_try_answers': sum(bool(turn['attempts']) and turn['attempts'][0]['assessment'] == 'correct' for turn in turns),
        },
    )


@app.get('/labs/<uuid:lab_id>/runs/<uuid:run_id>/review/<uuid:event_id>')
def lab_review_snapshot(lab_id, run_id, event_id):
    run = completed_run(lab_id, run_id)
    rows = execute(review_events_query(run, review_start_revision(run), REVIEW_EVENT_FIELDS + ',code')
                   .eq('id', str(event_id)))
    if not rows:
        raise LabError('This code snapshot is not part of the completed lab review.', 404)
    return jsonify(event=rows[0])
