package id.soalku.ai;

import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/mentor/soal")
@PreAuthorize("hasRole('MENTOR')")
public class MentorQuestionAiController {
    private final MentorQuestionAiService service;

    public MentorQuestionAiController(MentorQuestionAiService service) {
        this.service = service;
    }

    @PostMapping("/generate")
    public MentorQuestionAiService.QuestionsResponse generate(@RequestBody MentorQuestionAiService.GenerateRequest request) {
        return service.generate(request);
    }

    @PostMapping("/revise")
    public MentorQuestionAiService.QuestionsResponse revise(@RequestBody MentorQuestionAiService.ReviseRequest request) {
        return service.revise(request);
    }
}
