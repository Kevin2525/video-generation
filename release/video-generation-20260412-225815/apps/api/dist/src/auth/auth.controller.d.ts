import { UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import { AuthService } from './auth.service';
export declare class AuthController {
    private readonly authService;
    private readonly usersService;
    constructor(authService: AuthService, usersService: UsersService);
    login(dto: LoginDto): Promise<{
        accessToken: string;
        user: {
            id: string;
            email: string;
            displayName: string;
            roles: string[];
        };
    }>;
    me(userId: string): Promise<{
        id: string;
        email: string;
        displayName: string;
        roles: string[];
    } | null>;
}
