CREATE TABLE student_create_requests (
    creator_id BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    request_id VARCHAR(64) NOT NULL,
    student_id BIGINT REFERENCES students (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (creator_id, request_id)
);

CREATE INDEX student_create_requests_created_at_idx ON student_create_requests (created_at);
CREATE INDEX student_create_requests_student_id_idx ON student_create_requests (student_id);
