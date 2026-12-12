import unittest

from team_generator import generate_teams, suggest_upperclass_placements


def student(s_id, choices, prior=0, prior_3200=0, skills=''):
    return {
        'id': s_id, 'major': 'CS', 'class': '3200', 'choices': choices, 'gender': 'Male',
        'day': 'Wednesday', 'priorSemesters': prior, 'prior3200Semesters': prior_3200, 'skills': skills,
    }


class TieBreakTests(unittest.TestCase):
    """Two 3200s want project A, which only has room for one of them."""

    def setUp(self):
        self.projects = [{'name': name, 'type': 'SW', 'day': 'Wednesday'} for name in ('A', 'B')]
        self.config = {'min_team_size': 1, 'max_team_size': 1, 'min_upperclass_per_project': 0,
                       'balance_gender': False}

    def winner_of_a(self, students):
        result = generate_teams(students, self.projects, self.config)
        self.assertTrue(result['success'])
        return result['teams']['A'][0]

    def test_ranked_only_lets_no_bid_students_fill_open_seats(self):
        bidder = student('bidder', ['A'])
        no_bid = {**student('no-bid', ['A']), 'hasBid': False}
        result = generate_teams([bidder, no_bid], self.projects,
                                {**self.config, 'require_ranked_teams': True})
        self.assertEqual(result['teams'], {'A': ['bidder'], 'B': ['no-bid']})

    def test_ranked_only_still_builds_teams_when_not_everyone_can_get_a_ranked_team(self):
        # Both want only A, which has one seat: one of them has to go to B. Teams are still
        # made, with as few people as possible (one) on a team they didn't rank.
        result = generate_teams([student('first', ['A']), student('second', ['A'])],
                                self.projects, {**self.config, 'require_ranked_teams': True})
        self.assertTrue(result['success'])
        self.assertEqual(sorted(result['teams']['A'] + result['teams']['B']), ['first', 'second'])

    def test_ranked_only_puts_nobody_on_an_unranked_team_when_it_can_be_avoided(self):
        # Without the setting, the solver may trade one person's ranked seat for a better total.
        projects = [{'name': name, 'type': 'SW', 'day': 'Wednesday'} for name in ('A', 'B', 'C')]
        students = [student('one', ['A', 'B']), student('two', ['A']), student('three', ['B', 'C'])]
        result = generate_teams(students, projects, {**self.config, 'require_ranked_teams': True})
        ranks = {'one': ['A', 'B'], 'two': ['A'], 'three': ['B', 'C']}
        for team, ids in result['teams'].items():
            for s_id in ids:
                self.assertIn(team, ranks[s_id], f'{s_id} on {team}, which they did not rank')

    def test_score_is_the_choice_score_not_the_top_three_count(self):
        # Everyone gets their first pick, so the unranked stage scores 0 and the top-three stage
        # 2; the reported score must come from the choice-score stage, which is far larger.
        students = [student('one', ['A']), student('two', ['B'])]
        result = generate_teams(students, self.projects,
                                {**self.config, 'require_ranked_teams': True})
        self.assertGreater(result['score'], 2)

    def test_top_three_beats_weighted_preferences_and_skill(self):
        projects = [{'name': name, 'type': 'SW'} for name in ('A', 'B', 'C', 'D')]
        one = {**student('one', ['A', 'B', 'D']), 'skillScores': {'A': 1, 'D': 0}}
        two = {**student('two', ['B', 'A', 'C', 'D']), 'skillScores': {'A': 0, 'D': 1}}
        students = [one, two, student('three', ['B']), student('four', ['C'])]
        result = generate_teams(students, projects,
                                {**self.config, 'require_ranked_teams': True})
        self.assertEqual(result['teams'], {'A': ['two'], 'B': ['three'], 'C': ['four'], 'D': ['one']})

    def test_top_three_uses_stored_rank_when_an_earlier_choice_is_unavailable(self):
        one = {**student('one', ['A', 'B']), 'choiceRanks': {'A': 3, 'B': 4}}
        two = {**student('two', ['A', 'B']), 'choiceRanks': {'A': 1, 'B': 2}}
        result = generate_teams([one, two], self.projects,
                                {**self.config, 'require_ranked_teams': True})
        self.assertEqual(result['teams'], {'A': ['one'], 'B': ['two']})

    def test_second_time_3200_beats_first_time(self):
        # The first-timer has more semesters overall, but 3200 experience comes first.
        students = [student('new', ['A', 'B'], prior=4), student('back', ['A', 'B'], prior=1, prior_3200=1)]
        self.assertEqual(self.winner_of_a(students), 'back')
        self.assertEqual(self.winner_of_a(students[::-1]), 'back')

    def test_more_semesters_breaks_the_rest(self):
        students = [student('few', ['A', 'B'], prior=1), student('many', ['A', 'B'], prior=3)]
        self.assertEqual(self.winner_of_a(students), 'many')
        self.assertEqual(self.winner_of_a(students[::-1]), 'many')

    def test_never_costs_a_better_choice(self):
        # The veteran ranks B second, so giving them A would push the newcomer to an
        # unranked spot. Real choice scores win; the tie-break only settles true ties.
        students = [student('vet', ['A', 'B'], prior=5, prior_3200=2), student('new', ['A'])]
        self.assertEqual(self.winner_of_a(students), 'new')

    def test_skill_fit_breaks_a_full_tie(self):
        # Same experience, same choices: the student whose skills match project A wins it.
        projects = [{'name': 'A', 'type': 'SW', 'day': 'Wednesday', 'description': 'Python, Flask, SQL'},
                    {'name': 'B', 'type': 'SW', 'day': 'Wednesday', 'description': 'Welding'}]
        students = [student('weak', ['A', 'B'], prior=1, skills='Welding, CAD'),
                    student('fit', ['A', 'B'], prior=1, skills='Python, SQL')]
        for order in (students, students[::-1]):
            result = generate_teams(order, projects, self.config)
            self.assertTrue(result['success'])
            self.assertEqual(result['teams']['A'][0], 'fit')

    def test_skill_fit_never_beats_experience(self):
        projects = [{'name': 'A', 'type': 'SW', 'day': 'Wednesday', 'description': 'Python'},
                    {'name': 'B', 'type': 'SW', 'day': 'Wednesday', 'description': 'Welding'}]
        students = [student('vet', ['A', 'B'], prior=3, skills='Welding'),
                    student('fit', ['A', 'B'], prior=1, skills='Python')]
        result = generate_teams(students, projects, self.config)
        self.assertEqual(result['teams']['A'][0], 'vet')

    def test_provided_skill_scores_override_local(self):
        # Locally llm_high fits A not at all, but its provided score says a perfect fit, which
        # beats local_high's partial local fit. B fits nobody, so only A's fit decides.
        projects = [{'name': 'A', 'type': 'SW', 'day': 'Wednesday', 'description': 'Python'},
                    {'name': 'B', 'type': 'SW', 'day': 'Wednesday', 'description': 'Ceramics'}]
        a = student('llm_high', ['A', 'B'], prior=1, skills='Welding')
        a['skillScores'] = {'A': 1.0}
        b = student('local_high', ['A', 'B'], prior=1, skills='Python, Welding')
        result = generate_teams([b, a], projects, self.config)
        self.assertEqual(result['teams']['A'][0], 'llm_high')

    def test_suggest_3200_uses_the_same_order(self):
        students = [student('new', ['A', 'B'], prior=4), student('back', ['A', 'B'], prior=1, prior_3200=1)]
        result = suggest_upperclass_placements(students, self.projects, {'max_team_size': 1})
        self.assertTrue(result['success'])
        placed = {p['studentId']: p['projectName'] for p in result['placements']}
        self.assertEqual(placed, {'back': 'A', 'new': 'B'})


if __name__ == '__main__':
    unittest.main()
