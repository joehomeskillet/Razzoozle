//! Test matrix for Principal × Action × Resource authorization (WP-1: ADR #862).
//! Tests cover cross-owner, cross-tenant DENY cases plus allow-case coverage per resource.

#[cfg(test)]
mod tests {
    use crate::auth::authorize::authorize;
    use crate::auth::authorize::{
        Action, AssignmentAction, AuditAction, AuthContext, QuizAction, Resource, ResourceType,
        ResultsAction,
    };
    use crate::db::types::QuizVisibility;

    // Helper to create auth context
    fn ctx(
        role: &str,
        org_id: Option<i64>,
        class_id: Option<i64>,
        student_id: Option<i64>,
    ) -> AuthContext {
        AuthContext {
            actor_id: 1,
            actor_role: role.to_string(),
            organization_id: org_id,
            class_id,
            student_id,
        }
    }

    // Helper to create quiz resource
    fn quiz_resource(
        owner_id: Option<i64>,
        org_id: Option<i64>,
        visibility: Option<QuizVisibility>,
    ) -> Resource {
        Resource {
            resource_type: ResourceType::Quiz,
            owner_user_id: owner_id,
            organization_id: org_id,
            visibility,
            class_id: None,
            student_id: None,
        }
    }

    // Helper to create assignment resource
    fn assignment_resource(
        owner_id: Option<i64>,
        org_id: Option<i64>,
        class_id: Option<i64>,
    ) -> Resource {
        Resource {
            resource_type: ResourceType::Assignment,
            owner_user_id: owner_id,
            organization_id: org_id,
            visibility: None,
            class_id,
            student_id: None,
        }
    }

    // Helper to create results resource
    fn results_resource(
        student_id: Option<i64>,
        org_id: Option<i64>,
        owner_id: Option<i64>,
    ) -> Resource {
        Resource {
            resource_type: ResourceType::Results,
            owner_user_id: owner_id,
            organization_id: org_id,
            visibility: None,
            class_id: None,
            student_id,
        }
    }

    // ===== QUIZ TESTS =====

    #[test]
    fn quiz_platform_admin_allows_all_actions() {
        let admin_ctx = ctx("admin", Some(1), None, None);
        let quiz = quiz_resource(Some(2), Some(1), Some(QuizVisibility::Private));

        assert!(authorize(&admin_ctx, &Action::Quiz(QuizAction::Read), &quiz).is_allow());
        assert!(authorize(&admin_ctx, &Action::Quiz(QuizAction::Manage), &quiz).is_allow());
        assert!(authorize(&admin_ctx, &Action::Quiz(QuizAction::Study), &quiz).is_allow());
    }

    #[test]
    fn quiz_org_admin_reads_own_org_quiz() {
        let org_admin = ctx("organization_admin", Some(1), None, None);
        let quiz = quiz_resource(Some(2), Some(1), None);

        assert!(authorize(&org_admin, &Action::Quiz(QuizAction::Read), &quiz).is_allow());
    }

    #[test]
    fn quiz_org_admin_denied_cross_org_quiz() {
        let org_admin = ctx("organization_admin", Some(1), None, None);
        let quiz = quiz_resource(Some(2), Some(2), None);

        assert!(authorize(&org_admin, &Action::Quiz(QuizAction::Read), &quiz).is_deny());
    }

    #[test]
    fn quiz_teacher_creates_within_org() {
        let teacher = ctx("teacher", Some(1), None, None);
        let quiz = quiz_resource(None, Some(1), None);

        assert!(authorize(&teacher, &Action::Quiz(QuizAction::Create), &quiz).is_allow());
    }

    #[test]
    fn quiz_teacher_manages_own_quiz() {
        let teacher = ctx("teacher", Some(1), None, None);
        let quiz = quiz_resource(Some(1), Some(1), None);

        assert!(authorize(&teacher, &Action::Quiz(QuizAction::Manage), &quiz).is_allow());
    }

    #[test]
    fn quiz_teacher_denied_manage_other_quiz() {
        let teacher = ctx("teacher", Some(1), None, None);
        let quiz = quiz_resource(Some(2), Some(1), None);

        assert!(authorize(&teacher, &Action::Quiz(QuizAction::Manage), &quiz).is_deny());
    }

    #[test]
    fn quiz_teacher_shares_own_quiz() {
        let teacher = ctx("teacher", Some(1), None, None);
        let quiz = quiz_resource(Some(1), Some(1), None);

        assert!(authorize(&teacher, &Action::Quiz(QuizAction::Share), &quiz).is_allow());
    }

    #[test]
    fn quiz_org_admin_shares_own_org_quiz() {
        let org_admin = ctx("organization_admin", Some(1), None, None);
        let quiz = quiz_resource(Some(2), Some(1), None);

        assert!(authorize(&org_admin, &Action::Quiz(QuizAction::Share), &quiz).is_allow());
    }

    #[test]
    fn quiz_student_reads_class_quiz() {
        let student = ctx("student", Some(1), Some(10), Some(5));
        let mut quiz = quiz_resource(Some(2), Some(1), None);
        quiz.class_id = Some(10);

        assert!(authorize(&student, &Action::Quiz(QuizAction::Read), &quiz).is_allow());
    }

    #[test]
    fn quiz_student_denied_read_other_class_quiz() {
        let student = ctx("student", Some(1), Some(10), Some(5));
        let mut quiz = quiz_resource(Some(2), Some(1), None);
        quiz.class_id = Some(11);

        assert!(authorize(&student, &Action::Quiz(QuizAction::Read), &quiz).is_deny());
    }

    #[test]
    fn quiz_anonymous_reads_public_quiz() {
        let anon = ctx("anonymous", None, None, None);
        let quiz = quiz_resource(Some(1), Some(1), Some(QuizVisibility::Public));

        assert!(authorize(&anon, &Action::Quiz(QuizAction::Read), &quiz).is_allow());
    }

    #[test]
    fn quiz_anonymous_denied_private_quiz() {
        let anon = ctx("anonymous", None, None, None);
        let quiz = quiz_resource(Some(1), Some(1), Some(QuizVisibility::Private));

        assert!(authorize(&anon, &Action::Quiz(QuizAction::Read), &quiz).is_deny());
    }

    #[test]
    fn quiz_teacher_denied_create_without_org() {
        let teacher = ctx("teacher", None, None, None);
        let quiz = quiz_resource(None, None, None);

        assert!(authorize(&teacher, &Action::Quiz(QuizAction::Create), &quiz).is_deny());
    }

    #[test]
    fn quiz_teacher_denied_assign_cross_org() {
        let teacher = ctx("teacher", Some(1), None, None);
        let quiz = quiz_resource(Some(2), Some(2), None);

        assert!(authorize(&teacher, &Action::Quiz(QuizAction::Assign), &quiz).is_deny());
    }

    #[test]
    fn quiz_coteacher_reads_class_quiz() {
        let coteacher = ctx("co_teacher", Some(1), Some(10), None);
        let mut quiz = quiz_resource(Some(2), Some(1), None);
        quiz.class_id = Some(10);

        assert!(authorize(&coteacher, &Action::Quiz(QuizAction::Read), &quiz).is_allow());
    }

    #[test]
    fn quiz_coteacher_denied_read_other_class() {
        let coteacher = ctx("co_teacher", Some(1), Some(10), None);
        let mut quiz = quiz_resource(Some(2), Some(1), None);
        quiz.class_id = Some(11);

        assert!(authorize(&coteacher, &Action::Quiz(QuizAction::Read), &quiz).is_deny());
    }

    // ===== ASSIGNMENT TESTS =====

    #[test]
    fn assignment_platform_admin_allows_all_actions() {
        let admin = ctx("admin", Some(1), None, None);
        let assignment = assignment_resource(Some(2), Some(1), Some(10));

        assert!(authorize(
            &admin,
            &Action::Assignment(AssignmentAction::Create),
            &assignment
        )
        .is_allow());
        assert!(authorize(
            &admin,
            &Action::Assignment(AssignmentAction::Manage),
            &assignment
        )
        .is_allow());
        assert!(authorize(
            &admin,
            &Action::Assignment(AssignmentAction::ReadResults),
            &assignment
        )
        .is_allow());
    }

    #[test]
    fn assignment_teacher_creates_within_org() {
        let teacher = ctx("teacher", Some(1), None, None);
        let assignment = assignment_resource(None, Some(1), Some(10));

        assert!(authorize(
            &teacher,
            &Action::Assignment(AssignmentAction::Create),
            &assignment
        )
        .is_allow());
    }

    #[test]
    fn assignment_teacher_manages_own() {
        let teacher = ctx("teacher", Some(1), None, None);
        let assignment = assignment_resource(Some(1), Some(1), Some(10));

        assert!(authorize(
            &teacher,
            &Action::Assignment(AssignmentAction::Manage),
            &assignment
        )
        .is_allow());
    }

    #[test]
    fn assignment_teacher_denied_manage_other() {
        let teacher = ctx("teacher", Some(1), None, None);
        let assignment = assignment_resource(Some(2), Some(1), Some(10));

        assert!(authorize(
            &teacher,
            &Action::Assignment(AssignmentAction::Manage),
            &assignment
        )
        .is_deny());
    }

    #[test]
    fn assignment_student_reserves_own_class() {
        let student = ctx("student", Some(1), Some(10), Some(5));
        let assignment = assignment_resource(Some(2), Some(1), Some(10));

        assert!(authorize(
            &student,
            &Action::Assignment(AssignmentAction::AttemptReserve),
            &assignment
        )
        .is_allow());
    }

    #[test]
    fn assignment_student_denied_reserve_other_class() {
        let student = ctx("student", Some(1), Some(10), Some(5));
        let assignment = assignment_resource(Some(2), Some(1), Some(11));

        assert!(authorize(
            &student,
            &Action::Assignment(AssignmentAction::AttemptReserve),
            &assignment
        )
        .is_deny());
    }

    #[test]
    fn assignment_student_submits_with_token() {
        let student = ctx("student", Some(1), Some(10), Some(5));
        let assignment = assignment_resource(Some(2), Some(1), Some(10));

        assert!(authorize(
            &student,
            &Action::Assignment(AssignmentAction::Submit),
            &assignment
        )
        .is_allow());
    }

    #[test]
    fn assignment_student_denied_submit_no_student_id() {
        let student = ctx("student", Some(1), Some(10), None);
        let assignment = assignment_resource(Some(2), Some(1), Some(10));

        assert!(authorize(
            &student,
            &Action::Assignment(AssignmentAction::Submit),
            &assignment
        )
        .is_deny());
    }

    #[test]
    fn assignment_org_admin_reads_results() {
        let org_admin = ctx("organization_admin", Some(1), None, None);
        let assignment = assignment_resource(Some(2), Some(1), Some(10));

        assert!(authorize(
            &org_admin,
            &Action::Assignment(AssignmentAction::ReadResults),
            &assignment
        )
        .is_allow());
    }

    #[test]
    fn assignment_org_admin_denied_cross_org_results() {
        let org_admin = ctx("organization_admin", Some(1), None, None);
        let assignment = assignment_resource(Some(2), Some(2), Some(10));

        assert!(authorize(
            &org_admin,
            &Action::Assignment(AssignmentAction::ReadResults),
            &assignment
        )
        .is_deny());
    }

    #[test]
    fn assignment_teacher_reads_own_results() {
        let teacher = ctx("teacher", Some(1), None, None);
        let assignment = assignment_resource(Some(1), Some(1), Some(10));

        assert!(authorize(
            &teacher,
            &Action::Assignment(AssignmentAction::ReadResultsOwn),
            &assignment
        )
        .is_allow());
    }

    #[test]
    fn assignment_teacher_denied_read_other_results() {
        let teacher = ctx("teacher", Some(1), None, None);
        let assignment = assignment_resource(Some(2), Some(1), Some(10));

        assert!(authorize(
            &teacher,
            &Action::Assignment(AssignmentAction::ReadResultsOwn),
            &assignment
        )
        .is_deny());
    }

    #[test]
    fn assignment_student_reads_own_results() {
        let student = ctx("student", Some(1), Some(10), Some(5));
        let mut assignment = assignment_resource(Some(2), Some(1), Some(10));
        assignment.student_id = Some(5);

        assert!(authorize(
            &student,
            &Action::Assignment(AssignmentAction::ReadResultsOwn),
            &assignment
        )
        .is_allow());
    }

    #[test]
    fn assignment_student_denied_read_other_results() {
        let student = ctx("student", Some(1), Some(10), Some(5));
        let mut assignment = assignment_resource(Some(2), Some(1), Some(10));
        assignment.student_id = Some(6);

        assert!(authorize(
            &student,
            &Action::Assignment(AssignmentAction::ReadResultsOwn),
            &assignment
        )
        .is_deny());
    }

    #[test]
    fn assignment_teacher_denied_create_without_org() {
        let teacher = ctx("teacher", None, None, None);
        let assignment = assignment_resource(None, None, Some(10));

        assert!(authorize(
            &teacher,
            &Action::Assignment(AssignmentAction::Create),
            &assignment
        )
        .is_deny());
    }

    // ===== RESULTS TESTS =====

    #[test]
    fn results_platform_admin_allows_all() {
        let admin = ctx("admin", Some(1), None, None);
        let results = results_resource(Some(5), Some(1), Some(2));

        assert!(authorize(&admin, &Action::Results(ResultsAction::Export), &results).is_allow());
        assert!(authorize(&admin, &Action::Results(ResultsAction::Read), &results).is_allow());
    }

    #[test]
    fn results_org_admin_exports_own_org() {
        let org_admin = ctx("organization_admin", Some(1), None, None);
        let results = results_resource(Some(5), Some(1), Some(2));

        assert!(authorize(
            &org_admin,
            &Action::Results(ResultsAction::Export),
            &results
        )
        .is_allow());
    }

    #[test]
    fn results_org_admin_denied_cross_org() {
        let org_admin = ctx("organization_admin", Some(1), None, None);
        let results = results_resource(Some(5), Some(2), Some(2));

        assert!(authorize(
            &org_admin,
            &Action::Results(ResultsAction::Export),
            &results
        )
        .is_deny());
    }

    #[test]
    fn results_teacher_reads_class() {
        let teacher = ctx("teacher", Some(1), Some(10), None);
        let results = results_resource(Some(5), Some(1), Some(2));

        assert!(authorize(&teacher, &Action::Results(ResultsAction::Read), &results).is_allow());
    }

    #[test]
    fn results_student_reads_own() {
        let student = ctx("student", Some(1), Some(10), Some(5));
        let results = results_resource(Some(5), Some(1), Some(2));

        assert!(authorize(&student, &Action::Results(ResultsAction::Read), &results).is_allow());
    }

    #[test]
    fn results_student_denied_read_other() {
        let student = ctx("student", Some(1), Some(10), Some(5));
        let results = results_resource(Some(6), Some(1), Some(2));

        assert!(authorize(&student, &Action::Results(ResultsAction::Read), &results).is_deny());
    }

    #[test]
    fn results_teacher_denied_read_without_class() {
        let teacher = ctx("teacher", Some(1), None, None);
        let results = results_resource(Some(5), Some(1), Some(2));

        assert!(authorize(&teacher, &Action::Results(ResultsAction::Read), &results).is_deny());
    }

    #[test]
    fn results_org_admin_denied_without_org() {
        let org_admin = ctx("organization_admin", None, None, None);
        let results = results_resource(Some(5), Some(1), Some(2));

        assert!(authorize(&org_admin, &Action::Results(ResultsAction::Read), &results).is_deny());
    }

    // ===== AUDIT TESTS =====

    #[test]
    fn audit_platform_admin_reads() {
        let admin = ctx("admin", Some(1), None, None);
        let resource = Resource {
            resource_type: ResourceType::Audit,
            owner_user_id: None,
            organization_id: Some(1),
            visibility: None,
            class_id: None,
            student_id: None,
        };

        assert!(authorize(&admin, &Action::Audit(AuditAction::Read), &resource).is_allow());
    }

    #[test]
    fn audit_org_admin_reads_own_org() {
        let org_admin = ctx("organization_admin", Some(1), None, None);
        let resource = Resource {
            resource_type: ResourceType::Audit,
            owner_user_id: None,
            organization_id: Some(1),
            visibility: None,
            class_id: None,
            student_id: None,
        };

        assert!(authorize(&org_admin, &Action::Audit(AuditAction::Read), &resource).is_allow());
    }

    #[test]
    fn audit_org_admin_denied_without_org() {
        let org_admin = ctx("organization_admin", None, None, None);
        let resource = Resource {
            resource_type: ResourceType::Audit,
            owner_user_id: None,
            organization_id: None,
            visibility: None,
            class_id: None,
            student_id: None,
        };

        assert!(authorize(&org_admin, &Action::Audit(AuditAction::Read), &resource).is_deny());
    }

    #[test]
    fn audit_teacher_denied() {
        let teacher = ctx("teacher", Some(1), None, None);
        let resource = Resource {
            resource_type: ResourceType::Audit,
            owner_user_id: None,
            organization_id: Some(1),
            visibility: None,
            class_id: None,
            student_id: None,
        };

        assert!(authorize(&teacher, &Action::Audit(AuditAction::Read), &resource).is_deny());
    }

    // ===== CROSS-TENANT / CROSS-OWNER NEGATIVE TESTS =====

    #[test]
    fn cross_org_teacher_denied_manage_quiz() {
        let teacher_a = ctx("teacher", Some(1), None, None);
        let quiz_org_b = quiz_resource(Some(2), Some(2), None);

        assert!(authorize(&teacher_a, &Action::Quiz(QuizAction::Manage), &quiz_org_b).is_deny());
    }

    #[test]
    fn cross_org_teacher_denied_assign_quiz() {
        let teacher_a = ctx("teacher", Some(1), None, None);
        let quiz_org_b = quiz_resource(Some(2), Some(2), None);

        assert!(authorize(&teacher_a, &Action::Quiz(QuizAction::Assign), &quiz_org_b).is_deny());
    }

    #[test]
    fn cross_org_student_denied_read_quiz() {
        let student_org_a = ctx("student", Some(1), Some(10), Some(5));
        let mut quiz_org_b = quiz_resource(Some(2), Some(2), None);
        quiz_org_b.class_id = Some(20);

        assert!(authorize(&student_org_a, &Action::Quiz(QuizAction::Read), &quiz_org_b).is_deny());
    }

    #[test]
    fn invalid_role_defaults_to_anonymous() {
        let unknown = ctx("invalid_role", None, None, None);
        let quiz = quiz_resource(Some(1), Some(1), Some(QuizVisibility::Public));

        assert!(authorize(&unknown, &Action::Quiz(QuizAction::Read), &quiz).is_allow());
    }

    #[test]
    fn cross_class_student_denied_attempt_reserve() {
        let student = ctx("student", Some(1), Some(10), Some(5));
        let assignment = assignment_resource(Some(2), Some(1), Some(20));

        assert!(authorize(
            &student,
            &Action::Assignment(AssignmentAction::AttemptReserve),
            &assignment
        )
        .is_deny());
    }

    #[test]
    fn principal_isolation_quiz_read() {
        // Verify that a teacher cannot use student-level access to read a quiz without proper scoping
        let teacher = ctx("teacher", Some(1), None, None);
        let mut quiz = quiz_resource(Some(2), Some(1), None);
        quiz.class_id = Some(10); // Quiz is class-scoped

        // Teacher without class_id cannot read class-scoped quiz
        assert!(authorize(&teacher, &Action::Quiz(QuizAction::Read), &quiz).is_deny());
    }
}
